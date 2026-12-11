import { env } from '../config/env.js';
import { Product, slugify } from '../models/Product.js';
import { ApiError } from '../utils/ApiError.js';
import { cached, invalidate, keyFrom } from '../utils/cache.js';

const SORTS = {
  newest: { createdAt: -1 },
  price_asc: { price: 1 },
  price_desc: { price: -1 },
  rating: { rating: -1 },
};

const CACHE_NS = 'products';

/*
 * Caching notes:
 * - Admins always bypass the cache: the admin panel must see fresh data and hidden products.
 * - Stock shown in cached responses can be up to CACHE_TTL_SECONDS old. That is safe:
 *   cart and checkout always check stock against MongoDB (atomic reservation).
 *   Orders don't invalidate the cache, otherwise a flash sale would wipe it on every purchase.
 */
async function fromCache(req, res, key, ttl, loader) {
  if (req.user?.role === 'admin') {
    res.set('X-Cache', 'BYPASS');
    return loader();
  }
  const { value, status } = await cached(CACHE_NS, key, ttl, loader);
  res.set('X-Cache', status);
  return value;
}

export async function listProducts(req, res) {
  const q = req.validatedQuery;
  const keyword = q.keyword?.toLowerCase(); // text search is case-insensitive: better hit rate
  const { category, minPrice, maxPrice, sort, page, limit, includeInactive } = q;

  const filter = {};
  const isAdmin = req.user?.role === 'admin';
  if (!(isAdmin && includeInactive === 'true')) filter.isActive = true;
  if (category) filter.category = category;
  if (minPrice !== undefined || maxPrice !== undefined) {
    filter.price = {};
    if (minPrice !== undefined) filter.price.$gte = minPrice;
    if (maxPrice !== undefined) filter.price.$lte = maxPrice;
  }
  // text index search (word/stem based) instead of a regex that cannot use an index
  if (keyword) filter.$text = { $search: keyword };

  const key = `list:${keyFrom({ keyword, category, minPrice, maxPrice, sort, page, limit })}`;
  const data = await fromCache(req, res, key, env.cache.ttlSeconds, async () => {
    const [products, total] = await Promise.all([
      Product.find(filter)
        .sort(SORTS[sort])
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Product.countDocuments(filter),
    ]);
    return {
      products,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) || 1 },
    };
  });

  res.json({ success: true, ...data });
}

export async function getProduct(req, res) {
  const { idOrSlug } = req.params;
  const query = /^[a-f\d]{24}$/i.test(idOrSlug) ? { _id: idOrSlug } : { slug: idOrSlug };
  const product = await fromCache(req, res, `item:${idOrSlug.toLowerCase()}`, env.cache.ttlSeconds, () =>
    Product.findOne(query).lean()
  );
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
  await invalidate(CACHE_NS);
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
  await invalidate(CACHE_NS);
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
  await invalidate(CACHE_NS);
  res.json({ success: true, message: 'Product deactivated' });
}

export async function listCategories(req, res) {
  const categories = await fromCache(req, res, 'categories', env.cache.ttlSeconds * 5, () =>
    Product.distinct('category', { isActive: true })
  );
  res.json({ success: true, categories });
}
