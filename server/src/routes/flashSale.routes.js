import { Router } from 'express';
import * as flash from '../controllers/flashSale.controller.js';
import { adminOnly, optionalAuth, protect, protectStateless } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import {
  claimSchema,
  createFlashSaleSchema,
  listFlashSalesQuery,
} from '../validators/flashSale.validators.js';

const router = Router();

// stops one user from hammering the claim button with a script
const claimLimiter = rateLimit({
  name: 'flash-claim',
  windowSec: 10,
  max: 5,
  key: (req) => req.user._id.toString(),
  message: 'Slow down! Too many attempts.',
});

router.get('/', optionalAuth, validate(listFlashSalesQuery, 'query'), flash.listFlashSales);
router.get('/:id', flash.getFlashSale);
// stateless auth: losing buyers never touch MongoDB (see protectStateless)
router.post('/:id/claim', protectStateless, claimLimiter, validate(claimSchema), flash.claim);

router.post('/', protect, adminOnly, validate(createFlashSaleSchema), flash.createFlashSale);
router.delete('/:id', protect, adminOnly, flash.cancelFlashSale);

export default router;
