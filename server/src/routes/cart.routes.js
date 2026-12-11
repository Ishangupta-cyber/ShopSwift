import { Router } from 'express';
import * as cart from '../controllers/cart.controller.js';
import { protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { addToCartSchema, updateCartItemSchema } from '../validators/order.validators.js';

const router = Router();

router.use(protect);
router.get('/', cart.getCart);
router.post('/items', validate(addToCartSchema), cart.addToCart);
router.patch('/items/:productId', validate(updateCartItemSchema), cart.updateCartItem);
router.delete('/items/:productId', cart.removeCartItem);
router.delete('/', cart.clearCart);

export default router;
