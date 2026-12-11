import { Cart } from '../models/Cart.js';
import { Order } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { enqueueEmail } from '../queues/index.js';
import { ApiError } from '../utils/ApiError.js';
import { isDemoAdmin, maskOrder } from '../utils/privacy.js';

const FREE_SHIPPING_THRESHOLD = 999;
const SHIPPING_FEE = 49;
const TAX_RATE = 0.18;

const round = (n) => Math.round(n * 100) / 100;

// fire-and-forget: enqueueEmail never throws and must not delay the response
const notifyStatus = (order, status) =>
  enqueueEmail('order-status', { orderId: order._id.toString(), status }, `status-${order._id}-${status}`);

export function calculatePrices(items) {
  const itemsPrice = round(items.reduce((sum, i) => sum + i.price * i.quantity, 0));
  const shippingPrice = itemsPrice >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const taxPrice = round(itemsPrice * TAX_RATE);
  const totalPrice = round(itemsPrice + shippingPrice + taxPrice);
  return { itemsPrice, shippingPrice, taxPrice, totalPrice };
}

async function restoreStock(items) {
  if (!items.length) return;
  await Product.bulkWrite(
    items.map((i) => ({
      updateOne: { filter: { _id: i.product }, update: { $inc: { stock: i.quantity } } },
    }))
  );
}

/**
 * Creates an order from the user's cart.
 * Stock is reserved with a conditional atomic update ({ stock: { $gte: qty } }),
 * so two concurrent buyers can never push stock below zero. If any item fails,
 * already-reserved items are rolled back (compensating action, no replica set needed).
 */
export async function createOrder(req, res) {
  const { shippingAddress, paymentMethod } = req.body;
  const cart = await Cart.findOne({ user: req.user._id }).populate('items.product');
  if (!cart || cart.items.length === 0) throw ApiError.badRequest('Your cart is empty');

  const reserved = [];
  const orderItems = [];

  try {
    for (const { product, quantity } of cart.items) {
      if (!product || !product.isActive) {
        throw ApiError.badRequest('A product in your cart is no longer available');
      }
      const updated = await Product.findOneAndUpdate(
        { _id: product._id, isActive: true, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } },
        { returnDocument: 'after' }
      );
      if (!updated) {
        throw ApiError.conflict(`Not enough stock for "${product.name}"`);
      }
      reserved.push({ product: product._id, quantity });
      orderItems.push({
        product: product._id,
        name: product.name,
        image: product.images[0],
        price: product.price, // price always comes from the DB, never from the client
        quantity,
      });
    }

    const order = await Order.create({
      user: req.user._id,
      items: orderItems,
      shippingAddress,
      paymentMethod,
      ...calculatePrices(orderItems),
    });

    cart.items = [];
    await cart.save();

    enqueueEmail('order-confirmation', { orderId: order._id.toString() }, `confirm-${order._id}`);

    res.status(201).json({ success: true, order });
  } catch (err) {
    await restoreStock(reserved);
    throw err;
  }
}

export async function getMyOrders(req, res) {
  const orders = await Order.find({ user: req.user._id }).sort({ createdAt: -1 }).lean();
  res.json({ success: true, orders });
}

async function findAccessibleOrder(req) {
  const order = await Order.findById(req.params.id).populate('user', 'name email');
  if (!order) throw ApiError.notFound('Order not found');
  const isOwner = order.user._id.equals(req.user._id);
  if (!isOwner && req.user.role !== 'admin') throw ApiError.notFound('Order not found');
  return { order, isOwner };
}

export async function getOrder(req, res) {
  const { order, isOwner } = await findAccessibleOrder(req);
  const body = !isOwner && isDemoAdmin(req) ? maskOrder(order.toObject()) : order;
  res.json({ success: true, order: body });
}

/** Mock payment: a real gateway (Razorpay/Stripe) webhook would call this logic. */
export async function payOrder(req, res) {
  const { order, isOwner } = await findAccessibleOrder(req);
  if (!isOwner) throw ApiError.forbidden('Only the buyer can pay for this order');
  if (order.status !== 'pending') throw ApiError.badRequest(`Order is already ${order.status}`);

  order.status = 'paid';
  order.paidAt = new Date();
  await order.save();
  notifyStatus(order, 'paid');
  res.json({ success: true, order });
}

export async function cancelOrder(req, res) {
  const { order, isOwner } = await findAccessibleOrder(req);
  if (!isOwner && isDemoAdmin(req)) {
    throw ApiError.forbidden('The demo admin is read-only: changes are disabled in demo mode.');
  }
  if (!['pending', 'paid'].includes(order.status)) {
    throw ApiError.badRequest(`Cannot cancel an order that is ${order.status}`);
  }

  // atomic status flip prevents restoring stock twice on double-click / retries
  const cancelled = await Order.findOneAndUpdate(
    { _id: order._id, status: order.status },
    { status: 'cancelled', cancelledAt: new Date() },
    { returnDocument: 'after' }
  );
  if (!cancelled) throw ApiError.conflict('Order status changed, please retry');

  await restoreStock(order.items);
  notifyStatus(cancelled, 'cancelled');
  res.json({ success: true, order: cancelled });
}

// ---------- admin ----------

export async function listAllOrders(req, res) {
  const { status, page, limit } = req.validatedQuery;
  const filter = status ? { status } : {};
  const [orders, total] = await Promise.all([
    Order.find(filter)
      .populate('user', 'name email')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Order.countDocuments(filter),
  ]);
  res.json({
    success: true,
    orders: isDemoAdmin(req) ? orders.map(maskOrder) : orders,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
}

const ALLOWED_TRANSITIONS = {
  pending: ['paid', 'cancelled'],
  paid: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export async function updateOrderStatus(req, res) {
  const { status } = req.body;
  const order = await Order.findById(req.params.id);
  if (!order) throw ApiError.notFound('Order not found');

  if (!ALLOWED_TRANSITIONS[order.status].includes(status)) {
    throw ApiError.badRequest(`Cannot move order from ${order.status} to ${status}`);
  }

  if (status === 'cancelled') return cancelOrder(req, res);

  order.status = status;
  if (status === 'paid') order.paidAt = new Date();
  if (status === 'delivered') order.deliveredAt = new Date();
  await order.save();
  notifyStatus(order, status);
  res.json({ success: true, order });
}
