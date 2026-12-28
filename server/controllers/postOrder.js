import { managePostOrder } from '../services/postOrderService.js';

export async function postOrder(req, res) {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await managePostOrder(req.method === 'PUT' ? { ...req.body } : undefined);
    if (result.error) return res.status(result.status).json({ message: result.error });
    res.json(result);
  } catch (error) {
    console.error('Post order operation failed', error);
    res.status(500).json({ message: '글 순서를 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' });
  }
}
