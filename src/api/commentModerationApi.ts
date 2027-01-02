import { requestJson, requestVoid } from './client';
import type { CommentModerationPage, CommentQuery, CommentResult, CommentTarget, ModeratedComment } from '../types/comment';

export function fetchModerationComments(
  { page, visibility, pageSize = 20, ...filters }: CommentQuery,
  signal?: AbortSignal
): Promise<CommentModerationPage> {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize), visibility });
  for (const [name, value] of Object.entries(filters)) {
    if (value) query.set(name, value);
  }
  return requestJson(`/comments/moderation?${query}`, { cache: 'no-store', signal });
}

export async function updateModeratedComment(
  { id, expectedVersion }: CommentTarget, change: { hidden: boolean } | { action: 'trash' | 'restore' }
): Promise<ModeratedComment> {
  const response = await requestJson<{ comment: ModeratedComment }>(`/comments/moderation/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...change, expectedVersion })
  });
  return response.comment;
}

export async function setCommentsHidden(items: CommentTarget[], hidden: boolean): Promise<CommentResult[]> {
  const response = await requestJson<{ results: CommentResult[] }>('/comments/moderation/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items, hidden })
  });
  return response.results;
}

export function deleteModeratedComment({ id, expectedVersion }: CommentTarget): Promise<void> {
  return requestVoid(`/comments/moderation/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedVersion })
  });
}
