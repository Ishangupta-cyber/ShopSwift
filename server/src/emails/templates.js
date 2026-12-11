import { env } from '../config/env.js';

const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const shortId = (order) => order._id.toString().slice(-8);
const orderUrl = (order) => `${env.clientUrl}/orders/${order._id}`;

const layout = (title, body) => `
<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#111827">
  <h2 style="color:#4f46e5">⚡ ShopSwift</h2>
  <h3>${title}</h3>
  ${body}
  <p style="color:#6b7280;font-size:12px;margin-top:32px">You received this email because you placed an order on ShopSwift.</p>
</div>`;

export function orderConfirmationEmail(order, user) {
  const rows = order.items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0">${i.name} × ${i.quantity}</td><td style="text-align:right">${inr(i.price * i.quantity)}</td></tr>`
    )
    .join('');

  return {
    subject: `Order confirmed #${shortId(order)}`,
    html: layout(
      `Thanks for your order, ${user.name}!`,
      `<table style="width:100%;border-collapse:collapse">${rows}
        <tr><td style="padding-top:12px">Shipping</td><td style="text-align:right">${order.shippingPrice ? inr(order.shippingPrice) : 'Free'}</td></tr>
        <tr><td>GST</td><td style="text-align:right">${inr(order.taxPrice)}</td></tr>
        <tr><td><b>Total</b></td><td style="text-align:right"><b>${inr(order.totalPrice)}</b></td></tr>
      </table>
      <p>Payment: ${order.paymentMethod === 'COD' ? 'Cash on delivery' : 'Card'}</p>
      <p><a href="${orderUrl(order)}">View your order</a></p>`
    ),
    text: `Thanks for your order! Order #${shortId(order)}, total ${inr(order.totalPrice)}. ${orderUrl(order)}`,
  };
}

const STATUS_COPY = {
  paid: 'Payment received. We are preparing your order.',
  shipped: 'Good news: your order is on its way!',
  delivered: 'Your order has been delivered. Enjoy!',
  cancelled: 'Your order has been cancelled. Any payment will be refunded.',
};

export function orderStatusEmail(order, user, status) {
  const message = STATUS_COPY[status] ?? `Your order status is now ${status}.`;
  return {
    subject: `Order #${shortId(order)}: ${status}`,
    html: layout(
      `Hi ${user.name},`,
      `<p>${message}</p><p><a href="${orderUrl(order)}">Track your order</a></p>`
    ),
    text: `${message} ${orderUrl(order)}`,
  };
}
