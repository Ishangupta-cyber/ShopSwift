import { Router } from 'express';
import * as admin from '../controllers/admin.controller.js';
import { adminOnly, protect } from '../middleware/auth.js';

const router = Router();

router.use(protect, adminOnly);
router.get('/stats', admin.getStats);
router.get('/users', admin.listUsers);
router.get('/queues', admin.getQueueStats);
router.patch('/users/:id/role', admin.updateUserRole);

export default router;
