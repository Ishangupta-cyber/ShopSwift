/**
 * Measures the shop's real product queries WITHOUT and WITH the secondary indexes,
 * using explain('executionStats') plus wall-clock timing.
 *
 *   npm run seed -- --fresh --count=50000
 *   npm run bench:queries
 *
 * It drops the secondary product indexes, measures, recreates them and measures again,
 * so never point it at a production database.
 */
import mongoose from 'mongoose';
import { connectDB } from '../config/db.js';
import { env } from '../config/env.js';
import { Product } from '../models/Product.js';

if (env.isProd) {
  console.error('Refusing to run: this script drops indexes.');
  process.exit(1);
}

const RUNS = Number(process.argv.find((a) => a.startsWith('--runs='))?.split('=')[1] || 30);
const LIMIT = 12;

/**
 * Each case mirrors a real API call. Keyword search is compared as it actually changed:
 * the old unanchored $regex (before) vs the new $text index search (after).
 */
const cases = [
  {
    name: 'Home page (newest)',
    api: 'GET /products',
    query: () => Product.find({ isActive: true }).sort({ createdAt: -1 }).limit(LIMIT),
  },
  {
    name: 'Category page',
    api: '?category=electronics',
    query: () =>
      Product.find({ isActive: true, category: 'electronics' }).sort({ createdAt: -1 }).limit(LIMIT),
  },
  {
    name: 'Category + price range, cheapest first',
    api: '?category=fashion&minPrice=1000&maxPrice=3000&sort=price_asc',
    query: () =>
      Product.find({ isActive: true, category: 'fashion', price: { $gte: 1000, $lte: 3000 } })
        .sort({ price: 1 })
        .limit(LIMIT),
  },
  {
    name: 'Most expensive first',
    api: '?sort=price_desc',
    query: () => Product.find({ isActive: true }).sort({ price: -1 }).limit(LIMIT),
  },
  {
    name: 'Top rated',
    api: '?sort=rating',
    query: () => Product.find({ isActive: true }).sort({ rating: -1 }).limit(LIMIT),
  },
  {
    name: 'Keyword search',
    api: '?keyword=speaker',
    before: () =>
      Product.find({ isActive: true, name: { $regex: 'speaker', $options: 'i' } })
        .sort({ createdAt: -1 })
        .limit(LIMIT),
    after: () =>
      Product.find({ isActive: true, $text: { $search: 'speaker' } })
        .sort({ createdAt: -1 })
        .limit(LIMIT),
  },
  {
    name: 'Admin low-stock alert',
    api: 'GET /admin/stats',
    query: () => Product.find({ isActive: true, stock: { $lte: 5 } }).sort({ stock: 1 }).limit(10),
  },
];

/** Flattens the winning plan into e.g. "FETCH > IXSCAN(isActive_1_price_1)". */
function describePlan(explain) {
  const wp = explain.queryPlanner.winningPlan;
  let node = wp.queryPlan ?? wp; // SBE engine nests the plan under queryPlan
  const stages = [];
  while (node) {
    stages.push(node.indexName ? `${node.stage}(${node.indexName})` : node.stage);
    node = node.inputStage ?? node.inputStages?.[0];
  }
  return stages.join(' > ');
}

const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

async function measure(build) {
  const exp = await build().explain('executionStats');
  const stats = exp.executionStats;

  for (let i = 0; i < 3; i++) await build().lean(); // warm-up
  const times = [];
  for (let i = 0; i < RUNS; i++) {
    const t = process.hrtime.bigint();
    await build().lean();
    times.push(Number(process.hrtime.bigint() - t) / 1e6);
  }

  return {
    plan: describePlan(exp),
    docsExamined: stats.totalDocsExamined,
    keysExamined: stats.totalKeysExamined,
    returned: stats.nReturned,
    ms: median(times),
  };
}

async function measureAll(phase) {
  const out = [];
  for (const c of cases) out.push(await measure(c[phase] ?? c.query));
  return out;
}

async function dropSecondaryIndexes() {
  const keep = new Set(['_id_', 'slug_1']);
  for (const idx of await Product.collection.indexes()) {
    if (!keep.has(idx.name)) await Product.collection.dropIndex(idx.name);
  }
}

const fmt = (n) => n.toLocaleString('en-US');

async function main() {
  await connectDB();
  await Product.init(); // let autoIndex finish before we drop anything

  const total = await Product.estimatedDocumentCount();
  if (total < 10000) {
    console.warn(`Only ${total} products. Run "npm run seed -- --fresh --count=50000" for meaningful numbers.\n`);
  }

  console.log(`Benchmarking ${cases.length} queries on ${fmt(total)} products, median of ${RUNS} runs\n`);

  await dropSecondaryIndexes();
  const before = await measureAll('before');

  await Product.syncIndexes();
  const after = await measureAll('after');

  const rows = cases.map((c, i) => {
    const b = before[i];
    const a = after[i];
    return [
      `${c.name}<br><sub>\`${c.api}\`</sub>`,
      `${fmt(b.docsExamined)} docs · \`${b.plan}\``,
      `${fmt(a.docsExamined)} docs · \`${a.plan}\``,
      `${b.ms.toFixed(2)} → ${a.ms.toFixed(2)} ms`,
      `**${(b.ms / a.ms).toFixed(1)}×**`,
    ];
  });

  console.log('| Query | Before (no index) | After (indexed) | Median time | Speed-up |');
  console.log('|---|---|---|---|---|');
  for (const r of rows) console.log(`| ${r.join(' | ')} |`);

  const totalBefore = before.reduce((s, r) => s + r.docsExamined, 0);
  const totalAfter = after.reduce((s, r) => s + r.docsExamined, 0);
  console.log(
    `\nDocuments examined across all queries: ${fmt(totalBefore)} → ${fmt(totalAfter)} ` +
      `(${(100 - (totalAfter / totalBefore) * 100).toFixed(2)}% less)`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => mongoose.connection.close());
