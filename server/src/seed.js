/**
 * Seeds the database with an admin, a demo user and sample products.
 *   npm run seed            -> seed (keeps existing data)
 *   npm run seed -- --fresh -> wipe users/products/carts/orders first
 *   npm run seed -- --count=50000 -> generate extra products (for benchmarks / load tests)
 *   npm run seed -- --load-users=500 -> load-test buyers load1..load500@shopswift.dev / loadtest
 */
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { connectDB } from './config/db.js';
import { closeRedis, connectRedis } from './config/redis.js';
import { Cart } from './models/Cart.js';
import { FlashSale } from './models/FlashSale.js';
import { Order } from './models/Order.js';
import { CATEGORIES, Product, slugify } from './models/Product.js';
import { User } from './models/User.js';
import { invalidate } from './utils/cache.js';

const args = process.argv.slice(2);
const fresh = args.includes('--fresh');
const extraCount = Number(args.find((a) => a.startsWith('--count='))?.split('=')[1] || 0);
const loadUsers = Number(args.find((a) => a.startsWith('--load-users='))?.split('=')[1] || 0);

const img = (seed) => `https://picsum.photos/seed/${seed}/600/600`;

const baseProducts = [
  ['Wireless Noise-Cancelling Headphones', 'electronics', 'Sonic', 4999, 40],
  ['Mechanical Keyboard RGB', 'electronics', 'KeyPro', 3499, 25],
  ['4K Action Camera', 'electronics', 'Snapr', 7999, 8],
  ['Smart Fitness Band', 'electronics', 'Pulse', 1999, 60],
  ['Classic Denim Jacket', 'fashion', 'UrbanFit', 2499, 30],
  ['Running Sneakers', 'fashion', 'Stride', 3299, 3],
  ['Cotton Crew T-Shirt (Pack of 3)', 'fashion', 'Basics', 899, 100],
  ['Ceramic Pour-Over Coffee Set', 'home', 'Brewly', 1499, 15],
  ['Memory Foam Pillow', 'home', 'DreamRest', 1299, 45],
  ['LED Desk Lamp', 'home', 'Lumo', 999, 2],
  ['Clean Code (Paperback)', 'books', 'Prentice Hall', 699, 20],
  ['Designing Data-Intensive Applications', 'books', "O'Reilly", 1899, 12],
  ['Yoga Mat 6mm', 'sports', 'FlexCore', 799, 50],
  ['Adjustable Dumbbells 20kg', 'sports', 'IronGrip', 5499, 5],
  ['Vitamin C Face Serum', 'beauty', 'GlowLab', 549, 70],
  ['Beard Grooming Kit', 'beauty', 'Groomly', 1199, 18],
];

const NOW = Date.now();
const HOUR = 60 * 60 * 1000;

function makeProduct([name, category, brand, price, stock], i) {
  // spread creation dates over the past (base products are the newest)
  const createdAt = new Date(NOW - i * HOUR);
  return {
    name,
    slug: slugify(name),
    description: `${name} by ${brand}. High quality ${category} product, built to last and loved by thousands of customers.`,
    price,
    category,
    brand,
    stock,
    images: [img(slugify(name))],
    rating: Math.round((3.5 + ((i * 7) % 15) / 10) * 10) / 10,
    numReviews: (i * 13) % 200,
    isActive: i < 16 || i % 25 !== 0, // ~4% of generated products are hidden
    createdAt,
    updatedAt: createdAt,
  };
}

function generateProducts(count, offset) {
  const adjectives = ['Premium', 'Eco', 'Ultra', 'Classic', 'Pro', 'Smart', 'Compact', 'Deluxe'];
  const nouns = ['Bottle', 'Backpack', 'Speaker', 'Watch', 'Notebook', 'Shoes', 'Lamp', 'Mug'];
  return Array.from({ length: count }, (_, k) => {
    const i = offset + k;
    const name = `${adjectives[i % adjectives.length]} ${nouns[(i * 3) % nouns.length]} ${i}`;
    return makeProduct(
      [name, CATEGORIES[i % CATEGORIES.length], `Brand${i % 40}`, 199 + ((i * 37) % 9800), (i * 11) % 120],
      i
    );
  });
}

async function seed() {
  await connectDB();

  if (fresh) {
    await Promise.all([
      User.deleteMany(),
      Product.deleteMany(),
      Cart.deleteMany(),
      Order.deleteMany(),
      FlashSale.deleteMany(),
    ]);
    console.log('Cleared existing data');
  }

  // never create a publicly documented admin password on a real deployment
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || 'admin123';
  if (process.env.NODE_ENV === 'production' && !process.env.SEED_ADMIN_PASSWORD) {
    throw new Error('Set SEED_ADMIN_PASSWORD when seeding a production database');
  }
  const users = [
    { name: 'Admin', email: 'admin@shopswift.dev', password: adminPassword, role: 'admin' },
    { name: 'Demo User', email: 'user@shopswift.dev', password: 'user123', role: 'user' },
  ];
  for (const u of users) {
    if (!(await User.exists({ email: u.email }))) await User.create(u);
  }

  if (loadUsers > 0) {
    // low bcrypt cost ONLY for these throwaway load-test accounts, so 500 logins
    // don't spend a minute hashing; real users always get cost 12 via the model hook
    const hash = await bcrypt.hash('loadtest', 4);
    const ops = Array.from({ length: loadUsers }, (_, i) => ({
      updateOne: {
        filter: { email: `load${i + 1}@shopswift.dev` },
        update: { $setOnInsert: { name: `Load User ${i + 1}`, password: hash, role: 'user' } },
        upsert: true,
      },
    }));
    const r = await User.bulkWrite(ops, { ordered: false });
    console.log(`Load-test users: ${r.upsertedCount} created (load1..load${loadUsers}@shopswift.dev / loadtest)`);
  }

  const products = [...baseProducts.map(makeProduct), ...generateProducts(extraCount, baseProducts.length)];
  const ops = products.map((p) => ({
    updateOne: { filter: { slug: p.slug }, update: { $setOnInsert: p }, upsert: true },
  }));
  let inserted = 0;
  const BATCH = 5000;
  for (let i = 0; i < ops.length; i += BATCH) {
    const result = await Product.bulkWrite(ops.slice(i, i + BATCH), { ordered: false, timestamps: false });
    inserted += result.upsertedCount;
    if (ops.length > BATCH) console.log(`  ...${Math.min(i + BATCH, ops.length)}/${ops.length}`);
  }

  await connectRedis();
  await invalidate('products'); // don't serve the old catalog from cache

  console.log(
    `Users ready: admin@shopswift.dev / ${process.env.SEED_ADMIN_PASSWORD ? '(SEED_ADMIN_PASSWORD)' : 'admin123'}, user@shopswift.dev / user123`
  );
  console.log(`Products inserted: ${inserted} (total ${await Product.countDocuments()})`);
}

seed()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => Promise.allSettled([mongoose.connection.close(), closeRedis()]));
