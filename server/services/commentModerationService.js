import { readComments, writeComments } from '../models/commentModel.js';
import { readPosts } from '../models/postModel.js';
import { toSiteDateKey, toSiteDateTime } from '../config/timeZone.js';
import { isPostPublicVisible, isPostTrashed } from '../utils/postVisibility.js';
import { normalizePostStatus } from '../utils/normalizers/postNormalizers.js';
import { runWithDataStoreLock } from '../utils/storeLock.js';
import { nextPostTimestamp } from '../utils/postVersion.js';

const versionOf = comment => String(comment.updatedAt ?? comment.createdAt ?? '');
const isHidden = comment => Object.hasOwn(comment, 'hiddenAt');
const postInfo = (id, post, now) => ({
    id, title: post?.title ?? '삭제되었거나 없는 글', slug: post?.slug,
    status: !post ? 'missing' : isPostTrashed(post) ? 'trashed' : normalizePostStatus(post.status),
    publicVisible: Boolean(post && isPostPublicVisible(post, now))
});
const toAdminComment = (comment, post) => ({
    id: comment.id, postId: comment.postId, author: comment.author,
    content: comment.content, createdAt: comment.createdAt,
    moderation: { hidden: isHidden(comment), version: versionOf(comment), updatedAt: comment.updatedAt },
    post
});

// Manual hiding persists even when a draft or a trashed post is republished.
const visibilityOf = (comment, post) => {
    if (isHidden(comment)) return 'hidden';
    if (post.status === 'trashed') return 'trashed';
    return post.publicVisible ? 'public' : 'private';
};

const normalizeText = value => String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
const validDay = value => value === undefined || (
    typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Boolean(toSiteDateTime(value))
);

const parsePage = (value, fallback) => {
    if (value === undefined) return fallback;
    if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
};

export async function listModeratedComments(query = {}) {
    const requestedPage = parsePage(query.page, 1);
    const requestedSize = parsePage(query.pageSize, 20);
    const { visibility = 'all', sort = 'newest', q = '', postId = '', focusId = '', from, to } = query;
    if (!requestedPage || !requestedSize || !['all', 'visible', 'public', 'hidden', 'private', 'trashed'].includes(visibility)
        || !['newest', 'oldest'].includes(sort) || [q, postId, focusId].some(value => typeof value !== 'string')) {
        return { success: false, code: 'validation_error', error: '댓글 목록 조건이 올바르지 않습니다.' };
    }
    if (!validDay(from) || !validDay(to) || (from && to && from > to)) {
        return { success: false, code: 'validation_error', error: '댓글 작성일 범위를 확인해 주세요.' };
    }
    const search = normalizeText(q);
    if (search.length > 120) {
        return { success: false, code: 'validation_error', error: '검색어는 120자 이내로 입력해 주세요.' };
    }
    const pageSize = Math.min(requestedSize, 50);
    const [comments, posts] = await Promise.all([readComments(), readPosts({ detailId: '' })]);
    const now = Date.now();
    const postsById = new Map(posts.map(post => [post.id, post]));
    const commentPosts = new Map();
    const counts = { all: 0, public: 0, hidden: 0, private: 0, trashed: 0 };
    const filtered = [];
    for (const comment of comments) {
        // Keep the post selector stable across filters, even for a missing post.
        if (!commentPosts.has(comment.postId)) {
            commentPosts.set(comment.postId, postInfo(comment.postId, postsById.get(comment.postId), now));
        }
        if (postId && postId !== comment.postId) continue;
        const post = commentPosts.get(comment.postId);
        if (search && ![comment.content, comment.author, post.title].some(field => normalizeText(field).includes(search))) continue;
        const time = Date.parse(comment.createdAt);
        if (from || to) {
            if (!Number.isFinite(time)) continue;
            const day = toSiteDateKey(time);
            if ((from && day < from) || (to && day > to)) continue;
        }
        const state = visibilityOf(comment, post);
        counts.all++;
        counts[state]++;
        // Legacy "visible" means not manually hidden, regardless of the post.
        if (visibility === 'all' || visibility === state || (visibility === 'visible' && state !== 'hidden')) {
            filtered.push({ comment, post, time: Number.isFinite(time) ? time : -Infinity });
        }
    }
    const direction = sort === 'oldest' ? 1 : -1;
    filtered.sort((a, b) => direction * (a.time - b.time) || String(a.comment.id).localeCompare(String(b.comment.id)));
    const focusIndex = focusId ? filtered.findIndex(row => row.comment.id === focusId) : -1;
    const page = focusIndex < 0 ? requestedPage : Math.floor(focusIndex / pageSize) + 1;
    const offset = (page - 1) * pageSize;
    return { success: true, data: {
        comments: filtered.slice(offset, offset + pageSize).map(({ comment, post }) => toAdminComment(comment, post)),
        counts,
        posts: [...commentPosts.values()].map(({ id, title }) => ({ id, title }))
            .sort((a, b) => a.title.localeCompare(b.title, 'ko') || String(a.id).localeCompare(String(b.id))),
        total: filtered.length, page, pageSize, hasMore: offset + pageSize < filtered.length
    } };
}

export async function moderateComment(id, rawData = {}, permanent = false) {
    return runWithDataStoreLock(async () => {
        const comments = await readComments();
        const index = comments.findIndex(comment => comment.id === id);
        if (index < 0) return { success: false, code: 'not_found', error: '댓글을 찾을 수 없습니다. 목록을 새로고침해 주세요.' };
        const comment = comments[index];
        if (typeof rawData?.expectedVersion !== 'string') {
            return { success: false, code: 'precondition_required', error: '댓글의 최신 상태를 확인한 뒤 다시 시도해 주세요.' };
        }
        if (rawData.expectedVersion !== versionOf(comment)) {
            return { success: false, code: 'edit_conflict', error: '다른 탭에서 댓글 상태가 변경되었습니다. 목록을 새로고침해 주세요.' };
        }
        if (permanent) {
            await writeComments(comments.filter(item => item.id !== id));
            return { success: true };
        }
        if (typeof rawData.hidden !== 'boolean') {
            return { success: false, code: 'validation_error', error: '댓글 숨김 상태가 올바르지 않습니다.' };
        }
        const updated = { ...comment, updatedAt: nextPostTimestamp({ updatedAt: versionOf(comment) }) };
        if (rawData.hidden) updated.hiddenAt = updated.updatedAt;
        else delete updated.hiddenAt;
        const post = (await readPosts({ detailId: '' })).find(post => post.id === comment.postId);
        comments[index] = updated;
        await writeComments(comments);
        return { success: true, data: toAdminComment(updated, postInfo(comment.postId, post, Date.now())) };
    });
}
