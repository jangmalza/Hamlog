import { requestJson } from './client';
import type { Category } from '../types/category';
import type { Post } from '../types/blog';
import type { PostOrder, PostOrders } from '../../server/utils/postOrder.js';

export type OrderPost = Pick<Post, 'id' | 'title' | 'summary' | 'publishedAt' | 'featured' | 'cover' | 'category'>;

export interface OrderSnapshot {
  posts: OrderPost[];
  categories: Category[];
  orders: PostOrders;
  version: string;
}

const path = '/posts/manage/order';

export function fetchPostOrder(signal?: AbortSignal) {
  return requestJson<OrderSnapshot>(path, { signal, cache: 'no-store' });
}

export function savePostOrder(scope: string, order: PostOrder | null, version: string) {
  return requestJson<OrderSnapshot>(path, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scope, order, version })
  });
}
