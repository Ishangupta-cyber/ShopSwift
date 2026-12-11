import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';

/**
 * Demo shoppers share one account, so their orders would slowly drain the store's stock.
 * Orders by demo accounts are cancelled after maxAgeMs and their stock is returned.
 * Each cancel is an atomic status flip, so stock is never restored twice.
 */
export async function cleanupDemoOrders(maxAgeMs) {
  const demoUsers = await User.find({ isDemo: true }).distinct('_id');
  if (demoUsers.length === 0) return 0;

  const stale = await Order.find({
    user: { $in: demoUsers },
    status: { $in: ['pending', 'paid'] },
    createdAt: { $lt: new Date(Date.now() - maxAgeMs) },
  }).lean();

  let cancelled = 0;
  for (const order of stale) {
    const flipped = await Order.findOneAndUpdate(
      { _id: order._id, status: order.status },
      { status: 'cancelled', cancelledAt: new Date() }
    );
    if (!flipped) continue; // changed concurrently: someone else handled it
    await Product.bulkWrite(
      order.items.map((i) => ({
        updateOne: { filter: { _id: i.product }, update: { $inc: { stock: i.quantity } } },
      }))
    );
    cancelled++;
  }
  return cancelled;
}
