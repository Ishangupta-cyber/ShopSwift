import mongoose from 'mongoose';

const flashSaleSchema = new mongoose.Schema(
  {
    product: { type: mongoose.Schema.Types.ObjectId, ref: 'Product', required: true },
    salePrice: { type: Number, required: true, min: 0 },
    // units carved out of the product's normal stock for this sale
    quantity: { type: Number, required: true, min: 1 },
    perUserLimit: { type: Number, required: true, min: 1, max: 5, default: 1 },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    cancelled: { type: Boolean, default: false },
    // set once unsold units have been returned to normal stock
    settledAt: Date,
    unsoldReturned: Number,
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

// public list of live + upcoming sales, and startup sync of active sales
flashSaleSchema.index({ cancelled: 1, endsAt: 1 });

flashSaleSchema.virtual('status').get(function () {
  const now = Date.now();
  if (this.cancelled) return 'cancelled';
  if (now < this.startsAt.getTime()) return 'upcoming';
  if (now < this.endsAt.getTime()) return 'live';
  return 'ended';
});

flashSaleSchema.set('toJSON', { virtuals: true });

export const FlashSale = mongoose.model('FlashSale', flashSaleSchema);
