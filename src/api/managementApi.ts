import type { Post } from '../types/blog';
import { requestJson } from './client';
import { createPost, deletePost, updatePost, type UpdatePostInput } from './postApi';
import { formatSiteDate } from '../utils/siteTime';

export interface SelectedPost {
  id: string;
  title: string;
  updatedAt: string;
  tags: string[];
  hasEdit: boolean;
}

export interface ManagementPage {
  posts: Post[];
  total: number;
  page: number;
  pageSize: number;
  nextSchedule: number | null;
  counts: Record<'all' | 'published' | 'scheduled' | 'draft' | 'editing', number>;
  categories: string[];
  tags: string[];
  series: string[];
}

export const selectPost = (post: Post): SelectedPost => ({
  id: post.id, title: post.editDraft?.title ?? post.title, updatedAt: post.updatedAt ?? '',
  tags: post.tags, hasEdit: Boolean(post.editDraft)
});

export function loadManagementPage(query: string, signal: AbortSignal) {
  return requestJson<ManagementPage>('/posts/manage/list?' + query, { signal, cache: 'no-store' });
}

export function selectMatchingPosts(query: string, signal: AbortSignal) {
  return requestJson<{ selection: SelectedPost[] }>('/posts/manage/list?selection=1&' + query, { signal, cache: 'no-store' });
}

export async function loadManagedPost(target: SelectedPost, signal?: AbortSignal) {
  const full = await requestJson<Post>('/posts/manage/item/' + encodeURIComponent(target.id), { signal, cache: 'no-store' });
  if ((full.updatedAt ?? '') !== target.updatedAt) throw new Error('글이 변경되었습니다. 새로고침한 뒤 다시 시도하세요.');
  return full;
}

export const actionNames = {
  category: '카테고리 이동', addTags: '태그 추가', removeTags: '태그 제거',
  series: '시리즈 지정', private: '비공개 전환', publish: '공개 발행', duplicate: '글 복제', trash: '휴지통 이동'
};
export type Action = keyof typeof actionNames;

export async function applyAction(target: SelectedPost, action: Action, value: string) {
  if (action === 'trash') return deletePost(target.id, target.updatedAt);
  if (action === 'duplicate') {
    const full = await loadManagedPost(target);
    const source = value === 'editing' ? full.editDraft : full;
    if (!source) throw new Error('복제할 수정 초안이 없습니다.');
    return createPost({
      title: source.title + ' (복사본)', slug: source.slug + '-copy-' + Date.now(),
      status: 'draft', publishedAt: formatSiteDate(), tags: source.tags, category: source.category,
      contentHtml: source.contentHtml, contentJson: source.contentJson, sections: source.sections,
      cover: source.cover, summary: source.summary, autoSummary: source.autoSummary, series: source.series
    });
  }
  if (target.hasEdit) throw new Error('수정 초안을 먼저 반영하거나 폐기하세요.');
  const input: UpdatePostInput = { expectedUpdatedAt: target.updatedAt };
  const tags = value.split(',').map(tag => tag.trim().replace(/^#/, '')).filter(Boolean);
  switch (action) {
    case 'category': input.category = value; break;
    case 'addTags': input.tags = [...new Set([...target.tags, ...tags])]; break;
    case 'removeTags': input.tags = target.tags.filter(tag => !tags.includes(tag)); break;
    case 'series': input.series = value.trim(); input.seriesOrder = 0; break;
    case 'private': input.status = 'draft'; input.scheduledAt = ''; break;
    case 'publish': input.status = 'published'; input.publishedAt = formatSiteDate(); input.scheduledAt = ''; break;
  }
  return updatePost(target.id, input);
}
