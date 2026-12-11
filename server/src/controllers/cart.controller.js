import { Cart } from '../models/Cart.js';
import { Product } from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';

const PRODUCT_FIELDS = 'name slug price images stock isActive';

async function getOrCreateCart(userId) {
  return (
    (await Cart.findOne({ user: userId })) ?? (await Cart.create({ user: userId, items: [] }))
  );
}

/** Populates the cart, drops products that were removed, and computes totals. */
async function buildCartResponse(cart) {
  await cart.populate('items.product', PRODUCT_FIELDS);

  const validItems = cart.items.filter((i) => i.product && i.product.isActive);
  if (validItems.length !== cart.items.length) {
    cart.items = validItems;
    await cart.save();
  }

  const items = validItems.map((i) => ({
    product: i.product,
    quantity: i.quantity,
    subtotal: +(i.product.price * i.quantity).toFixed(2),
    inStock: i.product.stock >= i.quantity,
  }));

  return {
    items,
    totalItems: items.reduce((sum, i) => sum + i.quantity, 0),
    totalPrice: +items.reduce((sum, i) => sum + i.subtotal, 0).toFixed(2),
  };
}

async function findSellableProduct(productId, quantity) {
  const product = await Product.findById(productId).select('stock isActive').lean();
  if (!product || !product.isActive) throw ApiError.notFound('Product not found');
  if (product.stock < quantity) {
    throw ApiError.badRequest(`Only ${product.stock} left in stock`);
  }
  return product;
}

export async function getCart(req, res) {
  const cart = await getOrCreateCart(req.user._id);
  res.json({ success: true, cart: await buildCartResponse(cart) });
}

export async function addToCart(req, res) {
  const { productId, quantity } = req.body;
  const cart = await getOrCreateCart(req.user._id);
  const existing = cart.items.find((i) => i.product.toString() === productId);
  const newQty = Math.min((existing?.quantity ?? 0) + quantity, 20);

  await findSellableProduct(productId, newQty);

  if (existing) existing.quantity = newQty;
  else cart.items.push({ product: productId, quantity: newQty });
  await cart.save();

  res.json({ success: true, cart: await buildCartResponse(cart) });
}

export async function updateCartItem(req, res) {
  const { productId } = req.params;
  const { quantity } = req.body;
  const cart = await getOrCreateCart(req.user._id);
  const item = cart.items.find((i) => i.product.toString() === productId);
  if (!item) throw ApiError.notFound('Item not in cart');

  await findSellableProduct(productId, quantity);
  item.quantity = quantity;
  await cart.save();

  res.json({ success: true, cart: await buildCartResponse(cart) });
}

export async function removeCartItem(req, res) {
  const cart = await getOrCreateCart(req.user._id);
  cart.items = cart.items.filter((i) => i.product.toString() !== req.params.productId);
  await cart.save();
  res.json({ success: true, cart: await buildCartResponse(cart) });
}

export async function clearCart(req, res) {
  await Cart.updateOne({ user: req.user._id }, { $set: { items: [] } });
  res.json({ success: true, cart: { items: [], totalItems: 0, totalPrice: 0 } });
}
