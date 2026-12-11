import { Router } from 'express';
import * as products from '../controllers/product.controller.js';
import { adminOnly, optionalAuth, protect } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  createProductSchema,
  listProductsQuery,
  updateProductSchema,
} from '../validators/product.validators.js';

const router = Router();

router.get('/', optionalAuth, validate(listProductsQuery, 'query'), products.listProducts);
router.get('/categories', products.listCategories);
router.get('/:idOrSlug', optionalAuth, products.getProduct);

router.post('/', protect, adminOnly, validate(createProductSchema), products.createProduct);
router.patch('/:id', protect, adminOnly, validate(updateProductSchema), products.updateProduct);
router.delete('/:id', protect, adminOnly, products.deleteProduct);

export default router;
