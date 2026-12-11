import { Router } from 'express';
import * as auth from '../controllers/auth.controller.js';
import { protect } from '../middleware/auth.js';
import { demoLimiter, loginLimiter, registerLimiter } from '../middleware/rateLimit.js';
import { validate } from '../middleware/validate.js';
import { demoLoginSchema, loginSchema, registerSchema } from '../validators/auth.validators.js';

const router = Router();

router.post('/register', registerLimiter, validate(registerSchema), auth.register);
router.post('/login', validate(loginSchema), loginLimiter, auth.login);
router.get('/demo', auth.demoConfig);
router.post('/demo', demoLimiter, validate(demoLoginSchema), auth.demoLogin);
router.post('/refresh', auth.refresh);
router.post('/logout', auth.logout);
router.post('/logout-all', protect, auth.logoutAll);
router.get('/me', protect, auth.me);

export default router;
