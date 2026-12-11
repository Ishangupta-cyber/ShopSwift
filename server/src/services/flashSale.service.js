import mongoose from 'mongoose';
import { getRedis } from '../config/redis.js';
import { FlashSale } from '../models/FlashSale.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';

/*
 * Flash-sale inventory lives in Redis while a sale runs:
 *   flash:{id}:meta    hash: startsAt, endsAt (ms), limit, price, product, name, image
 *   flash:{id}:stock   units left
 *   flash:{id}:buyers  hash userId -> units bought
 *   flash:{id}:ver     version, bumped on every stock change
 *
 * Live updates carry the version, because emits from concurrent requests (or from
 * different API instances) can arrive out of order: clients ignore older versions.
 *
 * One Lua script checks the time window, the per-user limit and the stock, then
 * decrements atomically. Thousands of concurrent requests are serialized by Redis, so
 * the sale can never oversell, and losing requests never touch MongoDB.
 *
 * MongoDB stays the source of truth: if Redis loses the keys, they are rebuilt from
 * the orders that reference the sale (see loadSaleIntoRedis).
 */

const keys = (id) => ({
  meta: `flash:{${id}}:meta`, // {id} hash tag keeps a sale's keys on one Redis Cluster slot
  stock: `flash:{${id}}:stock`,
  buyers: `flash:{${id}}:buyers`,
  ver: `flash:{${id}}:ver`,
});

export const CLAIM = {
  OK: 1,
  NOT_LOADED: -1,
  NOT_STARTED: -2,
  ENDED: -3,
  LIMIT_REACHED: -4,
  SOLD_OUT: -5,
};

const CLAIM_LUA = `
local meta = redis.call('HMGET', KEYS[1], 'startsAt', 'endsAt', 'limit')
if not meta[1] then return {-1, 0} end

local t   = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
if now < tonumber(meta[1]) then return {-2, 0} end
if now >= tonumber(meta[2]) then return {-3, 0} end

local qty    = tonumber(ARGV[2])
local bought = tonumber(redis.call('HGET', KEYS[3], ARGV[1]) or '0')
if bought + qty > tonumber(meta[3]) then return {-4, bought} end

local stock = tonumber(redis.call('GET', KEYS[2]) or '0')
if stock < qty then return {-5, stock} end

local left = redis.call('DECRBY', KEYS[2], qty)
redis.call('HINCRBY', KEYS[3], ARGV[1], qty)
local ver = redis.call('INCR', KEYS[4])
return {1, left, ver}
`;

// undo a claim when the order could not be written to MongoDB
const RELEASE_LUA = `
local left = redis.call('INCRBY', KEYS[1], ARGV[2])
local bought = redis.call('HINCRBY', KEYS[2], ARGV[1], -tonumber(ARGV[2]))
if bought <= 0 then redis.call('HDEL', KEYS[2], ARGV[1]) end
local ver = redis.call('INCR', KEYS[3])
return {left, ver}
`;

function redisOrThrow() {
  const redis = getRedis();
  // unlike the cache, flash-sale inventory fails CLOSED: no Redis, no sale
  if (!redis) throw new ApiError(503, 'Flash sales are temporarily unavailable');
  if (!redis.flashClaim) {
    redis.defineCommand('flashClaim', { numberOfKeys: 4, lua: CLAIM_LUA });
    redis.defineCommand('flashRelease', { numberOfKeys: 3, lua: RELEASE_LUA });
  }
  return redis;
}

/** Units sold per user, counted from MongoDB orders (including cancelled ones). */
async function soldFromOrders(saleId) {
  const rows = await Order.aggregate([
    { $match: { flashSale: new mongoose.Types.ObjectId(String(saleId)) } },
    { $unwind: '$items' },
    { $group: { _id: '$user', qty: { $sum: '$items.quantity' } } },
  ]);
  return rows;
}

/**
 * Writes a sale's state into Redis. Remaining stock is rebuilt from orders, so this is
 * safe to call after a Redis restart. Cancelled flash orders count as sold: their units
 * go back to the product's normal stock, not into the sale.
 */
export async function loadSaleIntoRedis(sale, { force = false } = {}) {
  const redis = redisOrThrow();
  const k = keys(sale._id);
  if (!force && (await redis.exists(k.meta))) return;

  const product =
    sale.product?.name ? sale.product : await Product.findById(sale.product).select('name images').lean();
  const perUser = await soldFromOrders(sale._id);
  const sold = perUser.reduce((s, r) => s + r.qty, 0);
  const ttlMs = Math.max(new Date(sale.endsAt).getTime() - Date.now(), 0) + 24 * 3600 * 1000;

  const tx = redis.multi().del(k.meta, k.stock, k.buyers);
  tx.hset(k.meta, {
    startsAt: new Date(sale.startsAt).getTime(),
    endsAt: sale.cancelled ? Date.now() : new Date(sale.endsAt).getTime(),
    limit: sale.perUserLimit,
    price: sale.salePrice,
    product: String(product._id ?? sale.product),
    name: product.name,
    image: product.images?.[0] ?? '',
  });
  tx.set(k.stock, Math.max(sale.quantity - sold, 0));
  if (perUser.length) tx.hset(k.buyers, Object.fromEntries(perUser.map((r) => [String(r._id), r.qty])));
  tx.incr(k.ver); // never reset: clients must treat the rebuilt state as newer
  tx.pexpire(k.meta, ttlMs).pexpire(k.stock, ttlMs).pexpire(k.buyers, ttlMs).pexpire(k.ver, ttlMs);
  await tx.exec();
}

/** Loads every sale that hasn't ended yet. Called on API startup. */
export async function syncActiveSales() {
  if (!getRedis()) return 0;
  const sales = await FlashSale.find({ cancelled: false, endsAt: { $gt: new Date() } }).lean();
  for (const sale of sales) await loadSaleIntoRedis(sale);
  return sales.length;
}

const CLAIM_ERRORS = {
  [CLAIM.NOT_STARTED]: () => ApiError.badRequest('This sale has not started yet'),
  [CLAIM.ENDED]: () => ApiError.badRequest('This sale has ended'),
  [CLAIM.LIMIT_REACHED]: () => ApiError.conflict('You have reached the purchase limit for this sale'),
  [CLAIM.SOLD_OUT]: () => ApiError.conflict('Sold out!'),
};

/** Atomically reserves units for a user. Returns { remaining, version, meta }. */
export async function claimUnits(saleId, userId, quantity) {
  const redis = redisOrThrow();
  const k = keys(saleId);
  const run = () => redis.flashClaim(k.meta, k.stock, k.buyers, k.ver, String(userId), quantity);

  let [code, value, version] = await run();

  if (code === CLAIM.NOT_LOADED) {
    // first request after a Redis restart (or a sale that was never loaded)
    const sale = await FlashSale.findById(saleId).lean();
    if (!sale) throw ApiError.notFound('Flash sale not found');
    await loadSaleIntoRedis(sale);
    [code, value, version] = await run();
  }

  if (code !== CLAIM.OK) throw CLAIM_ERRORS[code]?.() ?? ApiError.badRequest('Cannot claim');

  const meta = await redis.hgetall(k.meta);
  return { remaining: value, version, meta };
}

/** Gives reserved units back. Returns { remaining, version } or null without Redis. */
export async function releaseUnits(saleId, userId, quantity) {
  if (!getRedis()) return null;
  const redis = redisOrThrow(); // ensures scripts are defined
  const k = keys(saleId);
  const [remaining, version] = await redis.flashRelease(k.stock, k.buyers, k.ver, String(userId), quantity);
  return { remaining, version };
}

/** { remaining, version } for many sales in one round trip (null when unknown). */
export async function stockStates(saleIds) {
  const redis = getRedis();
  if (!redis || saleIds.length === 0) return saleIds.map(() => null);
  const values = await redis.mget(saleIds.flatMap((id) => [keys(id).stock, keys(id).ver]));
  return saleIds.map((_, i) =>
    values[2 * i] === null ? null : { remaining: Number(values[2 * i]), version: Number(values[2 * i + 1] ?? 0) }
  );
}

/** Stops new claims immediately (used when an admin cancels a sale). Returns the new state. */
export async function closeSaleInRedis(saleId) {
  const redis = getRedis();
  if (!redis) return null;
  const k = keys(saleId);
  const [, [, remaining], [, version]] = await redis
    .multi()
    .hset(k.meta, 'endsAt', Date.now())
    .get(k.stock)
    .incr(k.ver)
    .exec();
  return { remaining: Number(remaining ?? 0), version };
}

/**
 * Returns unsold units to the product's normal stock. Idempotent: the settledAt
 * compare-and-set guarantees the stock is returned exactly once, even if the
 * settlement job runs twice or races with an admin cancel.
 */
export async function settleSale(saleId) {
  const sale = await FlashSale.findOneAndUpdate(
    { _id: saleId, settledAt: { $exists: false } },
    { settledAt: new Date() },
    { returnDocument: 'after' }
  );
  if (!sale) return { alreadySettled: true };

  const sold = (await soldFromOrders(saleId)).reduce((s, r) => s + r.qty, 0);
  const unsold = Math.max(sale.quantity - sold, 0);
  if (unsold > 0) await Product.updateOne({ _id: sale.product }, { $inc: { stock: unsold } });
  await FlashSale.updateOne({ _id: saleId }, { unsoldReturned: unsold });
  return { sold, unsold };
}

/**
 * Safety net for settlement: the delayed BullMQ job is the fast path, but delayed jobs
 * live in Redis and are lost if Redis loses its data. This sweep (run by the worker)
 * reads MongoDB, so every ended sale is eventually settled. settleSale is idempotent.
 */
export async function settleOverdueSales(graceMs) {
  const overdue = await FlashSale.find({
    settledAt: { $exists: false },
    endsAt: { $lt: new Date(Date.now() - graceMs) },
  })
    .select('_id')
    .lean();
  const results = [];
  for (const { _id } of overdue) results.push({ saleId: String(_id), ...(await settleSale(_id)) });
  return results;
}
