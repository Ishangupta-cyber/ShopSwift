import { FlashSale } from '../models/FlashSale.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { QUEUE_NAMES } from '../queues/connection.js';
import { enqueue, enqueueEmail } from '../queues/index.js';
import { emitStock } from '../realtime/socket.js';
import {
  claimUnits,
  closeSaleInRedis,
  loadSaleIntoRedis,
  releaseUnits,
  settleSale,
  stockStates,
} from '../services/flashSale.service.js';
import { ApiError } from '../utils/ApiError.js';
import { invalidate } from '../utils/cache.js';
import { calculatePrices } from './order.controller.js';

// settle a little after the end, so claims that passed the Lua check right before
// the deadline have finished writing their orders
export const SETTLE_GRACE_MS = 30 * 1000;

function scheduleSettlement(sale, runAt) {
  const delay = Math.max(new Date(runAt).getTime() - Date.now(), 0) + SETTLE_GRACE_MS;
  return enqueue(QUEUE_NAMES.flashSales, 'settle', { saleId: String(sale._id) }, {
    jobId: `settle-${sale._id}-${new Date(runAt).getTime()}`,
    delay,
  });
}

/** Remaining units + version; falls back to the full quantity when Redis has no state. */
const withStock = (sale, state) => ({
  remaining: state?.remaining ?? (sale.status === 'upcoming' ? sale.quantity : null),
  version: state?.version ?? 0,
});

/* ---------- public ---------- */

export async function listFlashSales(req, res) {
  const isAdmin = req.user?.role === 'admin';
  const includeAll = isAdmin && req.validatedQuery.include === 'all';
  const filter = includeAll ? {} : { cancelled: false, endsAt: { $gt: new Date() } };

  const sales = await FlashSale.find(filter)
    .populate('product', 'name slug images price')
    .sort(includeAll ? { createdAt: -1 } : { startsAt: 1 })
    .limit(100);

  const states = await stockStates(sales.map((s) => s._id));
  res.json({
    success: true,
    serverTime: Date.now(), // lets clients run countdowns on the server's clock
    sales: sales.map((s, i) => ({ ...s.toJSON(), ...withStock(s, states[i]) })),
  });
}

export async function getFlashSale(req, res) {
  const sale = await FlashSale.findById(req.params.id).populate('product', 'name slug images price');
  if (!sale) throw ApiError.notFound('Flash sale not found');
  const [state] = await stockStates([sale._id]);
  res.json({ success: true, serverTime: Date.now(), sale: { ...sale.toJSON(), ...withStock(sale, state) } });
}

/**
 * The hot path. Redis decides who wins in one atomic step; only winners reach MongoDB.
 * If writing the order fails, the reserved units are released back to the sale.
 */
export async function claim(req, res) {
  const { quantity, shippingAddress, paymentMethod } = req.body;
  const saleId = req.params.id;
  const userId = req.user._id;

  const { remaining, version, meta } = await claimUnits(saleId, userId, quantity);
  emitStock(saleId, remaining, version); // everyone watching sees the drop immediately

  let order;
  try {
    const items = [
      {
        product: meta.product,
        name: meta.name,
        image: meta.image || undefined,
        price: Number(meta.price),
        quantity,
      },
    ];
    order = await Order.create({
      user: userId,
      items,
      shippingAddress,
      paymentMethod,
      flashSale: saleId,
      ...calculatePrices(items),
    });
  } catch (err) {
    const released = await releaseUnits(saleId, userId, quantity);
    if (released) emitStock(saleId, released.remaining, released.version);
    throw err;
  }

  enqueueEmail('order-confirmation', { orderId: order._id.toString() }, `confirm-${order._id}`);
  res.status(201).json({ success: true, order, remaining });
}

/* ---------- admin ---------- */

export async function createFlashSale(req, res) {
  const { productId, salePrice, quantity, perUserLimit, startsAt, endsAt } = req.body;

  const product = await Product.findById(productId).select('price isActive stock').lean();
  if (!product || !product.isActive) throw ApiError.notFound('Product not found');
  if (salePrice >= product.price) {
    throw ApiError.badRequest('Sale price must be lower than the regular price');
  }

  // carve the sale's units out of normal stock atomically, so the two can't oversell
  const carved = await Product.findOneAndUpdate(
    { _id: productId, isActive: true, stock: { $gte: quantity } },
    { $inc: { stock: -quantity } }
  );
  if (!carved) throw ApiError.badRequest(`Only ${product.stock} units in stock`);

  let sale;
  try {
    sale = await FlashSale.create({
      product: productId,
      salePrice,
      quantity,
      perUserLimit,
      startsAt,
      endsAt,
      createdBy: req.user._id,
    });
  } catch (err) {
    await Product.updateOne({ _id: productId }, { $inc: { stock: quantity } });
    throw err;
  }

  await invalidate('products'); // product stock changed
  try {
    await loadSaleIntoRedis(sale);
  } catch (err) {
    console.warn('Sale saved but not loaded into Redis yet (loads on first claim):', err.message);
  }
  await scheduleSettlement(sale, sale.endsAt);

  res.status(201).json({ success: true, sale });
}

export async function cancelFlashSale(req, res) {
  const sale = await FlashSale.findOneAndUpdate(
    { _id: req.params.id, cancelled: false, endsAt: { $gt: new Date() } },
    { cancelled: true, endsAt: new Date() }, // a cancelled sale ends now
    { returnDocument: 'after' }
  );
  if (!sale) throw ApiError.badRequest('Sale not found, already ended or already cancelled');

  const state = await closeSaleInRedis(sale._id); // stop new claims right away
  if (state) emitStock(sale._id, 0, state.version);

  // settle after the grace period; settle inline if the queue is unavailable
  const job = await scheduleSettlement(sale, sale.endsAt);
  if (!job) {
    await settleSale(sale._id);
    await invalidate('products');
  }

  res.json({ success: true, sale });
}
