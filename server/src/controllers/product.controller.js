import { Product, slugify } from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';

const SORTS = {
  newest: { createdAt: -1 },
  price_asc: { price: 1 },
  price_desc: { price: -1 },
  rating: { rating: -1 },
};

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export async function listProducts(req, res) {
  const { keyword, category, minPrice, maxPrice, sort, page, limit, includeInactive } =
    req.validatedQuery;

  const filter = {};
  const isAdmin = req.user?.role === 'admin';
  if (!(isAdmin && includeInactive === 'true')) filter.isActive = true;
  if (category) filter.category = category;
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined) filter.price.$gte = minPrice;
    if (maxPrice !== undefined) filter.price.$lte = maxPrice;
  }
  if (keyword) filter.name = { $regex: escapeRegex(keyword), $options: 'i' };

  const [products, total] = await Promise.all([
    Product.find(filter)
      .sort(SORTS[sort])
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Product.countDocuments(filter),
  ]);

  res.json({
    success: true,
    products,
    pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
  });
}

export async function getProduct(req, res) {
  const { idOrSlug } = req.params;
  const query = /^[a-f\d]{24}$/i.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug };
  const product = await Product.findOne(query).lean();
  if (!product || (!product.isActive && req.user?.role !== 'admin')) {
    throw ApiError.notFound('Product not found');
  }
  res.json({ success: true, product });
}

async function uniqueSlug(name, excludeId) {
  const base = slugify(name) || 'product';
  let slug = base;
  let n = 1;
  while (await Product.exists({ slug, ...(excludeId && { _id: { $ne: excludeId } }) })) {
    slug = `${base}-${++n}`;
  }
  return slug;
}

export async function createProduct(req, res) {
  const product = await Product.create({
    ...req.body,
    slug: await uniqueSlug(req.body.name),
    createdBy: req.user._id,
  });
  res.status(201).json({ success: true, product });
}

export async function updateProduct(req, res) {
  const product = await Product.findById(req.params.id);
  if (!product) throw ApiError.notFound('Product not found');

  if (req.body.name && req.body.name !== product.name) {
    product.slug = await uniqueSlug(req.body.name, product._id);
  }
  Object.assign(product, req.body);
  await product.save();
  res.json({ success: true, product });
}

export async function deleteProduct(req, res) {
  // soft delete: keeps product references in past orders valid
  const product = await Product.findByIdAndUpdate(
    req.params.id,
    { isActive: false },
    { returnDocument: 'after' }
  );
  if (!product) throw ApiError.notFound('Product not found');
  res.json({ success: true, message: 'Product deactivated' });
}

export async function listCategories(_req, res) {
  const categories = await Product.distinct('category', { isActive: true });
  res.json({ success: true, categories });
}
