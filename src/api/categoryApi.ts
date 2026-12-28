import { requestJson } from './client';
import type { Category } from '../types/category';
import type { Post } from '../types/blog';

export type CategoryPost = Pick<Post, 'id' | 'title' | 'publishedAt' | 'status'> & {
  category: string;
  originalCategory: string;
  hasEdit: boolean;
  published: boolean;
};

export interface CategorySnapshot {
  categories: Category[];
  posts: CategoryPost[];
  version: string;
  reassignedCount?: number;
}

export type TransferMode = 'move' | 'merge' | 'delete';
export type CategoryChange =
  | { action: 'create'; name: string; parentId: string | null }
  | { action: 'edit'; id: string; name: string; parentId: string | null }
  | { action: 'reorder'; parentId: string | null; orderedIds: string[] }
  | { action: 'delete'; id: string; targetId: string }
  | { action: 'move' | 'merge'; sourceIds: string[]; targetId: string };

export async function fetchCategories(): Promise<Category[]> {
  return (await requestJson<{ categories: Category[] }>('/categories')).categories;
}

export function fetchCategorySnapshot() {
  return requestJson<CategorySnapshot>('/categories/manage', { cache: 'no-store' });
}

export function changeCategories(change: CategoryChange, version: string) {
  const headers = { 'Content-Type': 'application/json', 'If-Match': JSON.stringify(version) };
  const send = (path: string, method: string, data?: object) =>
    requestJson<CategorySnapshot>(
      '/categories' + path, { method, headers, body: JSON.stringify(data) }
    );
  switch (change.action) {
    case 'create': return send('', 'POST', { name: change.name, parentId: change.parentId });
    case 'edit': return send('/' + encodeURIComponent(change.id), 'PATCH', { name: change.name, parentId: change.parentId });
    case 'delete': return send('/' + encodeURIComponent(change.id) + '?targetId=' + encodeURIComponent(change.targetId), 'DELETE');
    case 'reorder': return send('/reorder', 'PATCH', { parentId: change.parentId, orderedIds: change.orderedIds });
    default: return send('/transfer', 'POST', {
      mode: change.action, sourceIds: change.sourceIds, targetId: change.targetId
    });
  }
}
