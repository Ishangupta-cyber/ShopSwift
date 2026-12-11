import { z } from 'zod';

export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
  email: z.email('Invalid email').toLowerCase(),
  password: z.string().min(6, 'Password must be at least 6 characters').max(100),
});

export const demoLoginSchema = z.object({
  role: z.enum(['shopper', 'admin']),
});

export const loginSchema = z.object({
  email: z.email('Invalid email').toLowerCase(),
  password: z.string().min(1, 'Password is required'),
});
