import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { User } from '../models/User.js';
import { getEmailQueue } from '../queues/index.js';
import { ApiError } from '../utils/ApiError.js';
import { isDemoAdmin, maskName, maskUser } from '../utils/privacy.js';

export async function getStats(req, res) {
  const [users, products, lowStock, ordersByStatus, revenue, recentOrders] = await Promise.all([
    User.countDocuments(),
    Product.countDocuments({ isActive: true }),
    Product.find({ isActive: true, stock: { $lte: 5 } })
      .select('name stock')
      .sort({ stock: 1 })
      .limit(10)
      .lean(),
    Order.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Order.aggregate([
      { $match: { status: { $in: ['paid', 'shipped', 'delivered'] } } },
      { $group: { _id: null, total: { $sum: '$totalPrice' } } },
    ]),
    Order.find()
      .populate('user', 'name')
      .sort({ createdAt: -1 })
      .limit(5)
      .select('totalPrice status createdAt user')
      .lean(),
  ]);

  const statusCounts = Object.fromEntries(ordersByStatus.map((s) => [s._id, s.count]));

  res.json({
    success: true,
    stats: {
      users,
      products,
      orders: Object.values(statusCounts).reduce((a, b) => a + b, 0),
      revenue: Math.round((revenue[0]?.total ?? 0) * 100) / 100,
      statusCounts,
      lowStock,
      recentOrders: isDemoAdmin(req)
        ? recentOrders.map((o) => ({ ...o, user: o.user && { ...o.user, name: maskName(o.user.name) } }))
        : recentOrders,
    },
  });
}

export async function listUsers(req, res) {
  const users = await User.find().sort({ createdAt: -1 }).lean();
  const clean = users.map(({ password, tokenVersion, __v, ...u }) => u);
  res.json({ success: true, users: isDemoAdmin(req) ? clean.map(maskUser) : clean });
}

export async function updateUserRole(req, res) {
  const { role } = req.body;
  if (!['user', 'admin'].includes(role)) throw ApiError.badRequest('Invalid role');
  if (req.params.id === req.user._id.toString()) {
    throw ApiError.badRequest('You cannot change your own role');
  }
  const user = await User.findByIdAndUpdate(
    req.params.id,
    { role, $inc: { tokenVersion: 1 } }, // force re-login so the new role takes effect
    { returnDocument: 'after' }
  );
  if (!user) throw ApiError.notFound('User not found');
  res.json({ success: true, user });
}

export async function getQueueStats(_req, res) {
  const queue = getEmailQueue();
  if (!queue) return res.json({ success: true, queues: {} });
  try {
    const counts = await queue.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed');
    res.json({ success: true, queues: { emails: counts } });
  } catch (err) {
    throw new ApiError(503, `Queue unavailable: ${err.message}`);
  }
}
