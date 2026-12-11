import { z } from 'zod';
import { ORDER_STATUSES } from '../models/Order.js';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');

export const addToCartSchema = z.object({
  productId: objectId,
  quantity: z.coerce.number().int().min(1).max(20).default(1),
});

export const updateCartItemSchema = z.object({
  quantity: z.coerce.number().int().min(1).max(20),
});

export const createOrderSchema = z.object({
  shippingAddress: z.object({
    fullName: z.string().trim().min(2).max(80),
    address: z.string().trim().min(5).max(200),
    city: z.string().trim().min(2).max(60),
    postalCode: z.string().trim().min(3).max(12),
    country: z.string().trim().min(2).max(60),
    phone: z.string().trim().regex(/^[+\d\s-]{7,15}$/, 'Invalid phone number'),
  }),
  paymentMethod: z.enum(['COD', 'CARD']).default('COD'),
});

export const updateOrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
});

export const listOrdersQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
