import { Router } from 'express';
import * as orders from '../controllers/order.controller.js';
import { adminOnly, protect } from '../middleware/auth.js';
import { orderLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import {
  createOrderSchema,
  listOrdersQuery,
  updateOrderStatusSchema,
} from '../validators/order.validators.js';

const router = Router();

router.use(protect);
router.post('/', orderLimiter, validate(createOrderSchema), orders.createOrder);
router.get('/mine', orders.getMyOrders);
router.get('/', adminOnly, validate(listOrdersQuery, 'query'), orders.listAllOrders);
router.get('/:id', orders.getOrder);
router.patch('/:id/pay', orders.payOrder);
router.patch('/:id/cancel', orders.cancelOrder);
router.patch(
  '/:id/status',
  adminOnly,
  validate(updateOrderStatusSchema),
  orders.updateOrderStatus
);

export default router;
