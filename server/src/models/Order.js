import mongoose from 'mongoose';

export const ORDER_STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'cancelled'];

const orderItemSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    // snapshot of product data at purchase time, so later edits don't change old orders
    name: { type: String, required: true },
    image: { type: String },
    price: { type: Number, required: true, min: 0 },
    quantity: { type: Number, required: true, min: 1 },
  },
  { _id: false }
);

const orderSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    items: {
      type: [orderItemSchema],
      validate: [(v) => v.length > 0, 'Order must have at least one item'],
    },
    shippingAddress: {
      fullName: { type: String, required: true },
      address: { type: String, required: true },
      city: { type: String, required: true },
      postalCode: { type: String, required: true },
      country: { type: String, required: true },
      phone: { type: String, required: true },
    },
    paymentMethod: { type: String, enum: ['COD', 'CARD'], default: 'COD' },
    flashSale: { type: mongoose.Schema.Types.ObjectId, ref: 'FlashSale' },
    itemsPrice: { type: Number, required: true },
    shippingPrice: { type: Number, required: true },
    taxPrice: { type: Number, required: true },
    totalPrice: { type: Number, required: true },
    status: { type: String, enum: ORDER_STATUSES, default: 'pending' },
    paidAt: Date,
    deliveredAt: Date,
    cancelledAt: Date,
  },
  { timestamps: true }
);

// "my orders" page: equality on user, sorted by newest
orderSchema.index({ user: 1, createdAt: -1 });
// admin orders list filtered by status, newest first
orderSchema.index({ status: 1, createdAt: -1 });
// rebuilding flash-sale state from orders (sparse: most orders aren't flash orders)
orderSchema.index({ flashSale: 1 }, { sparse: true });
// admin orders list without a filter + recent orders on the dashboard
orderSchema.index({ createdAt: -1 });

export const Order = mongoose.model('Order', orderSchema);
