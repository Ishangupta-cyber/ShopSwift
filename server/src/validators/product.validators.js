import { z } from 'zod';
import { CATEGORIES } from '../models/Product.js';

const productBase = {
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().min(10).max(2000),
  price: z.coerce.number().min(0),
  category: z.enum(CATEGORIES),
  brand: z.string().trim().max(60).optional(),
  images: z.array(z.url()).max(6).optional(),
  stock: z.coerce.number().int().min(0),
  isActive: z.boolean().optional(),
};

export const createProductSchema = z.object(productBase);
export const updateProductSchema = z.object(productBase).partial();

export const listProductsQuery = z.object({
  keyword: z.string().trim().max(100).optional(),
  category: z.enum(CATEGORIES).optional(),
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'rating']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  includeInactive: z.enum(['true', 'false']).optional(),
});
