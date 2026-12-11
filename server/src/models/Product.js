import mongoose from 'mongoose';

export const CATEGORIES = ['electronics', 'fashion', 'home', 'books', 'sports', 'beauty'];

const productSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true },
    description: { type: String, required: true, maxlength: 2000 },
    price: { type: Number, required: true, min: 0 },
    category: { type: String, required: true, enum: CATEGORIES },
    brand: { type: String, trim: true, default: 'Generic' },
    images: { type: [String], default: [] },
    stock: { type: Number, required: true, min: 0, default: 0 },
    rating: { type: Number, min: 0, max: 5, default: 0 },
    numReviews: { type: Number, min: 0, default: 0 },
    isActive: { type: Boolean, default: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true }
);

/*
 * Indexes follow the ESR rule (Equality -> Sort -> Range) for the shop's real queries.
 * `isActive` leads every index because every public query filters on it.
 * Measured impact: see docs/PERFORMANCE.md (npm run bench:queries).
 */
// category page, newest first (default listing with a category filter)
productSchema.index({ isActive: 1, category: 1, createdAt: -1 });
// category + price range / price sort
productSchema.index({ isActive: 1, category: 1, price: 1 });
// all products: newest, price sort / price range, top rated
productSchema.index({ isActive: 1, createdAt: -1 });
productSchema.index({ isActive: 1, price: 1 });
productSchema.index({ isActive: 1, rating: -1 });
// admin low-stock alert
productSchema.index({ isActive: 1, stock: 1 });
// keyword search: replaces an unanchored $regex that always scanned every document
productSchema.index(
  { name: 'text', brand: 'text', description: 'text' },
  { name: 'product_text_search', weights: { name: 10, brand: 5, description: 1 } }
);

export function slugify(text) {
  return text
    .toString()
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export const Product = mongoose.model('Product', productSchema);
