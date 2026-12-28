import type { PostOrders } from '../../server/utils/postOrder.js';
import type { Post, PostInput, PostRevision, PostRevisionDetail } from '../data/blogData';
import { requestJson, requestVoid } from './client';
import type { SearchPage, SearchPost } from '../types/search';
import { normalizeSearchQuery } from '../utils/searchQuery';

export type SavePostInput = PostInput;

export type UpdatePostInput = Partial<SavePostInput> & {
  expectedUpdatedAt: string;
  editAction?: 'save' | 'apply' | 'discard';
};

interface PostListResponse {
  orders?: PostOrders;
  posts: Post[];
  total: number;
}

interface PostViewResponse {
  slug: string;
  views: number;
}

export async function fetchPosts(summaryOnly = false, editorId?: string): Promise<PostListResponse> {
  const path = editorId === undefined ? '/posts' : '/posts?editor=' + encodeURIComponent(editorId);
  const data = await requestJson<PostListResponse>(summaryOnly ? '/posts?summary=true' : path);
  return data;
}

export async function fetchPostBySlug(slug: string): Promise<Post> {
  return requestJson<Post>(`/posts/${encodeURIComponent(slug)}`);
}

export async function createPost(payload: SavePostInput): Promise<Post> {
  return requestJson<Post>('/posts', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
}

export async function updatePost(id: string, payload: UpdatePostInput): Promise<Post> {
  return requestJson<Post>(`/posts/${id}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
}

export async function deletePost(id: string, expectedUpdatedAt: string): Promise<void> {
  await requestVoid(`/posts/${id}`, {
    method: 'DELETE', headers: { 'If-Match': JSON.stringify(expectedUpdatedAt) }
  });
}

export async function fetchTrashedPosts(signal?: AbortSignal): Promise<Post[]> {
  const data = await requestJson<PostListResponse>('/posts/trash/list', { signal });
  return data.posts;
}

export async function restoreTrashedPost(post: Post, source?: 'editing'): Promise<Post> {
  return requestJson<Post>(`/posts/${encodeURIComponent(post.id)}/trash/restore`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedDeletedAt: post.deletedAt, source })
  });
}

export async function permanentlyDeletePost(post: Post, confirmTitle: string): Promise<void> {
  return requestVoid(`/posts/${encodeURIComponent(post.id)}/permanent`, {
    method: 'DELETE', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedDeletedAt: post.deletedAt, confirmTitle })
  });
}

export async function recordPostView(slug: string): Promise<PostViewResponse> {
  return requestJson<PostViewResponse>(`/posts/${encodeURIComponent(slug)}/view`, {
    method: 'POST'
  });
}

export async function fetchPostRevisions(id: string, signal?: AbortSignal): Promise<PostRevision[]> {
  return requestJson<PostRevision[]>(`/posts/${encodeURIComponent(id)}/revisions`, { signal });
}

export async function fetchPostRevision(id: string, revisionId: string, signal?: AbortSignal): Promise<PostRevisionDetail> {
  return requestJson<PostRevisionDetail>(`/posts/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}`, { signal });
}

export async function restorePostRevision(id: string, revisionId: string, expectedUpdatedAt: string): Promise<Post> {
  return requestJson<Post>(`/posts/${encodeURIComponent(id)}/revisions/${encodeURIComponent(revisionId)}/restore`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expectedUpdatedAt })
  });
}

export async function searchPosts(
  query: string,
  options: { category?: string | null; tag?: string | null; series?: string | null; page?: number; pageSize?: number; signal?: AbortSignal } = {}
): Promise<SearchPage> {
  const page = options.page ?? 1;
  const pageSize = options.pageSize ?? 25;
  const params = new URLSearchParams({ q: normalizeSearchQuery(query), page: String(page), pageSize: String(pageSize) });
  if (options.category) params.set('category', options.category);
  if (options.tag) params.set('tag', options.tag);
  if (options.series) params.set('series', options.series);
  const result = await requestJson<SearchPage | SearchPost[]>(`/search?${params}`, { signal: options.signal }, true);
  // Rolling older servers and existing mocks return a capped array without a
  // continuation token. Treat it as complete instead of repeating page one.
  return Array.isArray(result)
    ? { posts: result, total: result.length, page, pageSize, hasMore: false }
    : result;
}
