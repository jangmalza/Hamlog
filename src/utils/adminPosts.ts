import type { Post, PostStatus } from '../types/blog';
import { isPostVisible, normalizePostStatus } from './postStatus';
import { revisionPlainText } from './revisionComparison';

export const postSortOptions = {
    published: '발행일순', updated: '최근 수정순', created: '최근 작성순', views: '조회수순', scheduled: '예약 임박순'
};
export type PostSort = keyof typeof postSortOptions;
export const reviewLabels = { cover: '대표 이미지 없음', summary: '요약 없음', category: '미분류' };
export type ReviewFilter = keyof typeof reviewLabels;

export const needsReview = (post: Post, field: ReviewFilter) => {
    if (field === 'cover') return !post.cover?.trim();
    if (field === 'summary') return !post.summary?.trim() || post.summary.trim() === '요약이 없습니다.';
    return !post.category?.trim() || post.category.trim() === '미분류';
};

// A past schedule stays on the stored post for revision and editing purposes.
export const adminStatus = (post: Post, now: number): PostStatus =>
    isPostVisible(post, now) ? 'published' : normalizePostStatus(post.status);

const searchIndex = new WeakMap<Post, string>();
export function searchableText(post: Post) {
    let text = searchIndex.get(post);
    if (text === undefined) {
        const body = revisionPlainText({ contentJson: post.contentJson, contentHtml: post.contentHtml ?? '' });
        const edit = post.editDraft;
        const workingText = edit ? revisionPlainText({ contentJson: edit.contentJson, contentHtml: edit.contentHtml ?? '' }) : '';
        text = [post.title, post.slug, post.summary, post.category, post.series, ...post.tags,
            edit?.title, edit?.summary, edit?.slug, edit?.series, ...(edit?.tags ?? []), workingText,
            body, ...(post.sections ?? []).map(section => section.content)].join(' ').replace(/\s+/g, ' ').toLowerCase();
        searchIndex.set(post, text);
    }
    return text;
}

export const sortPosts = (posts: Post[], sort: PostSort, now: number) => {
    const rank = (post: Post) => {
        switch (sort) {
            case 'views': return post.views ?? 0;
            case 'created': return Date.parse(post.createdAt || post.publishedAt);
            case 'updated': return Date.parse(post.updatedAt || post.publishedAt);
            case 'scheduled': return adminStatus(post, now) === 'scheduled' && post.scheduledAt
                ? -Date.parse(post.scheduledAt) : -Infinity;
            default: return Date.parse(post.publishedAt);
        }
    };
    return [...posts].sort((a, b) => rank(b) - rank(a) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
};
