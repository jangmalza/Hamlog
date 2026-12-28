import express from 'express';
import {
  getCategories,
  getCategoryManagement,
  transferCategories,
  createCategory,
  deleteCategory,
  reorderCategories,
  updateCategory
} from '../controllers/categoryController.js';

import { authenticateToken } from '../middleware/auth.js';
import { requireTrustedOrigin } from '../middleware/trustedOrigin.js';
import { publicBodyParsers } from '../middleware/bodyParser.js';

const router = express.Router();

router.get('/', getCategories);
router.get('/manage', authenticateToken, getCategoryManagement);
router.post('/transfer', authenticateToken, requireTrustedOrigin, ...publicBodyParsers, transferCategories);
router.post('/', authenticateToken, requireTrustedOrigin, ...publicBodyParsers, createCategory);
router.patch('/reorder', authenticateToken, requireTrustedOrigin, ...publicBodyParsers, reorderCategories); // Specific routes before parameters
router.delete('/:name', authenticateToken, requireTrustedOrigin, deleteCategory);
router.patch('/:id', authenticateToken, requireTrustedOrigin, ...publicBodyParsers, updateCategory);

export const categoryRouter = router;
