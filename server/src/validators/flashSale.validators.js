import { z } from 'zod';
import { createOrderSchema } from './order.validators.js';

const MAX_DURATION_MS = 7 * 24 * 3600 * 1000;

export const createFlashSaleSchema = z
  .object({
    productId: z.string().regex(/^[a-f\d]{24}$/i, 'Invalid product id'),
    salePrice: z.coerce.number().min(1),
    quantity: z.coerce.number().int().min(1).max(10000),
    perUserLimit: z.coerce.number().int().min(1).max(5).default(1),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
  })
  .refine((d) => d.endsAt > d.startsAt, { message: 'endsAt must be after startsAt', path: ['endsAt'] })
  .refine((d) => d.endsAt > new Date(), { message: 'endsAt must be in the future', path: ['endsAt'] })
  .refine((d) => d.endsAt - d.startsAt <= MAX_DURATION_MS, {
    message: 'A flash sale can last at most 7 days',
    path: ['endsAt'],
  });

export const claimSchema = createOrderSchema.extend({
  quantity: z.coerce.number().int().min(1).max(5).default(1),
});

export const listFlashSalesQuery = z.object({
  include: z.enum(['active', 'all']).default('active'),
});
