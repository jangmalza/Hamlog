import { randomUUID } from 'crypto';
import { readPosts, writePosts } from '../models/postModel.js';
import {
    buildPostRevision,
    readPostRevisions, writePostRevisions, readRevisionHead
} from '../models/revisionModel.js';
import { savePostWithRevisions } from '../models/postSaveModel.js';
import { createCategoryUnlocked } from './categoryService.js';
import { buildRevisionRestoreInput, normalizePostData } from '../utils/postHelpers.js';
import { filterPublicPosts, findPublicPostBySlug, isPostPublicVisible, isPostTrashed, isPostDeletionPending } from '../utils/postVisibility.js';
import { aliasesAfterSlugChange, postOwnsSlug, withoutPostAliases } from '../utils/postSlugAliases.js';
import { normalizePostViews } from '../utils/normalizers/postNormalizers.js';
import { runWithDataStoreLock } from '../utils/storeLock.js';
import {
    applyPostViews,
    incrementPostView,
    readPostViews
} from '../models/postViewModel.js';
import { toPostSummaries } from '../utils/postSummaries.js';
import { nextPostTimestamp } from '../utils/postVersion.js';
import { beginPostDeletion } from '../models/postDeletionModel.js';
import { completePostDeletionUnlocked } from './postDeletionService.js';

// Working copies live only in the private revision store. The public post,
// its aliases, category, feed and publication date are untouched until apply.
function editorPost(post, head) {
    if (!head || head.baseUpdatedAt !== (post.updatedAt ?? '') || head.snapshot?.id !== post.id) return post;
    if (head.event === 'discarded') return { ...post, updatedAt: head.savedAt };
    if (head.event !== 'editing') return post;
    return { ...post, updatedAt: head.savedAt, editDraft: head.snapshot };
}

async function withEditorCopy(post, summaryOnly = false) {
    if (post.status === 'draft') return post;
    const head = await readRevisionHead(post.id, true);
    if (!summaryOnly && head?.event === 'editing') {
        return editorPost(post, await readRevisionHead(post.id));
    }
    return editorPost(post, head);
}

async function editorPosts(posts, detailId) {
    // Bound simultaneous history reads. Each file may contain 25 full documents.
    const result = [];
    for (let offset = 0; offset < posts.length; offset += 8) {
        result.push(...await Promise.all(posts.slice(offset, offset + 8).map(post =>
            withEditorCopy(post, detailId !== undefined && detailId !== post.id))));
    }
    return result;
}

async function saveWorkingCopy(existing, revisions, data) {
    const current = editorPost(existing, revisions[0]);
    const savedAt = nextPostTimestamp(current);
    const snapshot = data
        ? { ...data, id: existing.id, status: 'draft', scheduledAt: undefined, updatedAt: savedAt }
        : existing;
    const head = {
        ...buildPostRevision(snapshot, data ? 'editing' : 'discarded'),
        baseUpdatedAt: existing.updatedAt ?? '', savedAt
    };
    await writePostRevisions(existing.id, [head, ...revisions]);
    return { success: true, data: editorPost(existing, head) };
}

const serializeComparablePost = (post) => JSON.stringify(post ?? null);

const arePostsEquivalent = (left, right) => (
    serializeComparablePost(left) === serializeComparablePost(right)
);

async function saveRevisedPost(posts, index, post, revisions, event) {
    const previous = posts[index];
    const history = [...revisions];
    if (!arePostsEquivalent(history[0]?.snapshot, previous)) {
        history.unshift(buildPostRevision(previous, 'baseline'));
    }
    history.unshift(buildPostRevision(post, event));
    posts[index] = post;
    await savePostWithRevisions(posts, post.id, history, previous);
}

const toRevisionSummary = (revision) => ({
    id: revision.id,
    postId: revision.postId,
    savedAt: revision.savedAt,
    event: revision.event,
    title: revision.title || revision.snapshot?.title || '',
    slug: revision.slug || revision.snapshot?.slug || '',
    status: revision.snapshot?.status ?? revision.status ?? 'draft',
    scheduledAt: revision.snapshot?.scheduledAt || undefined
});

const readPostsAndViews = detailId => Promise.all([readPosts({ detailId }), readPostViews()]);

const readPostsWithViews = async detailId => {
    const [posts, views] = await readPostsAndViews(detailId);
    return applyPostViews(posts, views);
};

export async function getAllPostsService(includeAll = false, summaryOnly = false, detailId) {
    const posts = await readPostsWithViews(detailId);
    const visiblePosts = includeAll ? posts.filter(post => !isPostTrashed(post)) : filterPublicPosts(posts);
    return {
        success: true,
        data: summaryOnly ? toPostSummaries(visiblePosts) : includeAll ? await editorPosts(visiblePosts, detailId) : visiblePosts.map(withoutPostAliases)
    };
}

export async function getManagementPostService(id) {
    const posts = await readPostsWithViews(id);
    const post = posts.find(item => item.id === id && !isPostTrashed(item));
    return post ? withEditorCopy(post) : null;
}

export async function getPostBySlugService(slug) {
    const posts = await readPostsWithViews();
    const post = findPublicPostBySlug(posts, String(slug ?? '').trim());

    if (!post || !isPostPublicVisible(post)) {
        return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
    }

    return { success: true, data: withoutPostAliases(post) };
}

export async function createPostService(rawData) {
    return runWithDataStoreLock(async () => {
        // 1. Normalize & Validate Input
        const { error, data } = normalizePostData(rawData);

        if (error) {
            return { success: false, error, code: 'validation_error' };
        }

        // 2. Check Slug Uniqueness
        const allPosts = await readPosts();
        if (allPosts.some(post => postOwnsSlug(post, data.slug))) {
            return { success: false, error: '슬러그가 이미 존재합니다.', code: 'duplicate_slug' };
        }

        // 3. Side Effects (Category)
        await createCategoryUnlocked(data.category);

        // 4. Create New Post
        const createdAt = new Date().toISOString();
        const newPost = {
            id: `post-${randomUUID()}`,
            createdAt,
            updatedAt: createdAt,
            ...data
        };

        const next = [newPost, ...allPosts];
        await savePostWithRevisions(next, newPost.id, [buildPostRevision(newPost, 'created')]);

        return { success: true, data: newPost };
    });
}

export async function getPostRevisionsService(id) {
    const allPosts = await readPosts();
    const existing = allPosts.find(post => post.id === id);

    if (!existing) {
        return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
    }

    const revisions = await readPostRevisions(id);
    return { success: true, data: revisions.map(toRevisionSummary) };
}

export async function getPostRevisionService(id, revisionId) {
    const allPosts = await readPosts();
    if (!allPosts.some(post => post.id === id)) {
        return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
    }
    const revisions = await readPostRevisions(id);
    const revision = revisions.find(item => item.id === revisionId && item.snapshot);
    if (!revision) {
        return { success: false, error: '리비전을 찾을 수 없습니다.', code: 'not_found' };
    }
    return { success: true, data: { ...toRevisionSummary(revision), snapshot: revision.snapshot } };
}

export async function recordPostViewService(slug) {
    return runWithDataStoreLock(async () => {
        const normalizedSlug = String(slug ?? '').trim();
        if (!normalizedSlug) {
            return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
        }

        const allPosts = await readPosts();
        const index = allPosts.findIndex(post => postOwnsSlug(post, normalizedSlug));

        if (index === -1 || !isPostPublicVisible(allPosts[index])) {
            return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
        }

        const targetPost = allPosts[index];
        const nextViews = await incrementPostView(
            targetPost.id,
            normalizePostViews(targetPost.views)
        );

        return {
            success: true,
            data: {
                slug: targetPost.slug,
                views: nextViews
            }
        };
    });
}

export async function updatePostService(id, rawData) {
    return runWithDataStoreLock(async () => {
        const [allPosts, views] = await readPostsAndViews();
        const index = allPosts.findIndex(post => post.id === id);

        if (index === -1) {
            return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
        }

        const [existing] = applyPostViews([allPosts[index]], views);

        if (isPostTrashed(existing)) {
            return { success: false, error: '휴지통의 글은 먼저 복원해 주세요.', code: 'edit_conflict' };
        }

        if (typeof rawData?.expectedUpdatedAt !== 'string') {
            return {
                success: false,
                error: '현재 저장본의 버전을 확인한 뒤 저장해 주세요.',
                code: 'precondition_required'
            };
        }
        // An explicit empty token supports legacy posts without updatedAt;
        // omitting the token must never bypass concurrent-edit protection.
        const revisions = await readPostRevisions(existing.id);
        const current = editorPost(existing, revisions[0]);
        if (rawData.expectedUpdatedAt !== String(current.updatedAt ?? '')) {
            return {
                success: false,
                error: '다른 탭 또는 세션에서 글이 먼저 수정되었습니다. 최신 글을 다시 불러온 뒤 저장해 주세요.',
                code: 'edit_conflict'
            };
        }

        if (rawData.editAction === 'discard') {
            if (!current.editDraft) return { success: false, error: '폐기할 수정 초안이 없습니다.', code: 'edit_conflict' };
            return saveWorkingCopy(existing, revisions, null);
        }
        if (rawData.editAction === 'save') {
            if (existing.status === 'draft') return { success: false, error: '비공개 글은 일반 초안으로 저장해 주세요.', code: 'edit_conflict' };
            const { error, data } = normalizePostData(
                { ...rawData, status: 'draft', scheduledAt: '' }, current.editDraft ?? existing
            );
            if (error) return { success: false, error, code: 'validation_error' };
            return saveWorkingCopy(existing, revisions, data);
        }
        if (current.editDraft && rawData.editAction !== 'apply') {
            return { success: false, error: '수정 초안을 먼저 반영하거나 폐기해 주세요.', code: 'edit_conflict' };
        }
        if (rawData.editAction && rawData.editAction !== 'apply') {
            return { success: false, error: '지원하지 않는 저장 방식입니다.', code: 'validation_error' };
        }

        // 1. Normalize & Validate Input (merging with existing)
        const { error, data } = normalizePostData(rawData, existing);

        if (error) {
            return { success: false, error, code: 'validation_error' };
        }

        // 2. Check Slug Uniqueness (if changed)
        if (data.slug !== existing.slug) {
            if (allPosts.some(post => post.id !== id && postOwnsSlug(post, data.slug))) {
                return { success: false, error: '슬러그가 이미 존재합니다.', code: 'duplicate_slug' };
            }
        }

        // 3. Side Effects (Category)
        await createCategoryUnlocked(data.category);

        // 4. Update Post
        const updatedPost = {
            ...existing,
            ...data,
            previousSlugs: aliasesAfterSlugChange(existing, data.slug)
        };
        updatedPost.updatedAt = nextPostTimestamp(current);

        await saveRevisedPost(allPosts, index, updatedPost, revisions, 'updated');

        return { success: true, data: updatedPost };
    });
}

// clock: where the restore reads the time (the system clock; a test passes its own).
export async function restorePostRevisionService(id, revisionId, rawData = {}, { clock = Date.now } = {}) {
    return runWithDataStoreLock(async () => {
        const [allPosts, views] = await readPostsAndViews();
        const index = allPosts.findIndex(post => post.id === id);

        if (index === -1) {
            return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
        }

        const [existing] = applyPostViews([allPosts[index]], views);
        if (isPostTrashed(existing)) {
            return { success: false, error: '휴지통의 글은 먼저 복원해 주세요.', code: 'edit_conflict' };
        }
        if (typeof rawData?.expectedUpdatedAt !== 'string') {
            return { success: false, error: '현재 저장본의 버전을 확인한 뒤 복구해 주세요.', code: 'precondition_required' };
        }
        const revisions = await readPostRevisions(existing.id);
        const current = editorPost(existing, revisions[0]);
        if (rawData.expectedUpdatedAt !== String(current.updatedAt ?? '')) {
            return { success: false, error: '다른 탭 또는 세션에서 글이 먼저 수정되었습니다. 최신 글을 다시 불러온 뒤 복구해 주세요.', code: 'edit_conflict' };
        }
        const targetRevision = revisions.find(revision => revision.id === revisionId);

        if (!targetRevision?.snapshot) {
            return { success: false, error: '리비전을 찾을 수 없습니다.', code: 'not_found' };
        }

        // Restoring a working copy must not unpublish the live post.
        if (targetRevision.event === 'editing' && existing.status !== 'draft') {
            const normalized = normalizePostData(targetRevision.snapshot);
            if (normalized.error) return { success: false, error: normalized.error, code: 'validation_error' };
            return saveWorkingCopy(existing, revisions, normalized.data);
        }

        // One clock reading for both checks: a schedule that passes between
        // them would otherwise be kept and then refused.
        const now = clock();
        const { input } = buildRevisionRestoreInput(targetRevision.snapshot, existing, now);
        const { error, data } = normalizePostData(input, existing, { now });

        if (error) {
            return { success: false, error, code: 'validation_error' };
        }

        if (data.slug !== existing.slug) {
            if (allPosts.some(post => post.id !== id && postOwnsSlug(post, data.slug))) {
                return { success: false, error: '슬러그가 이미 존재합니다.', code: 'duplicate_slug' };
            }
        }

        await createCategoryUnlocked(data.category);

        const restoredPost = {
            ...existing,
            ...data,
            id: existing.id,
            // Keep all current reservations, never replace them with the older
            // revision's alias list or client-controlled metadata.
            previousSlugs: aliasesAfterSlugChange(existing, data.slug)
        };
        restoredPost.updatedAt = nextPostTimestamp(current);

        await saveRevisedPost(allPosts, index, restoredPost, revisions, 'restored');

        return { success: true, data: restoredPost };
    });
}

export async function deletePostService(id, ifMatch) {
    return runWithDataStoreLock(async () => {
        const allPosts = await readPostsWithViews();
        const existing = allPosts.find(post => post.id === id);
        if (!existing) {
            return { success: false, error: '포스트를 찾을 수 없습니다.', code: 'not_found' };
        }
        if (isPostTrashed(existing)) return { success: true };
        const current = await withEditorCopy(existing);
        if (ifMatch && ifMatch !== JSON.stringify(current.updatedAt ?? '')) {
            return { success: false, code: 'edit_conflict', error: '다른 탭에서 수정된 글입니다. 최신 내용을 확인한 뒤 삭제해 주세요.' };
        }
        const deletedAt = nextPostTimestamp(current);
        // Keep it private even if an older server that does not know deletedAt is rolled back into service.
        await writePosts(allPosts.map(post => post.id === id ? {
            ...post, status: 'draft', deletedAt, updatedAt: deletedAt,
            trashedEditVersion: current.editDraft ? current.updatedAt : undefined
        } : post));
        return { success: true };
    });
}

export async function getTrashedPostsService() {
    const posts = await readPostsWithViews('');
    const trash = toPostSummaries(posts.filter(isPostTrashed)
        .sort((left, right) => Date.parse(right.deletedAt) - Date.parse(left.deletedAt)));
    for (const post of trash) {
        if (!post.trashedEditVersion || isPostDeletionPending(post)) continue;
        const head = await readRevisionHead(post.id, true);
        if (head?.event === 'editing' && head.savedAt === post.trashedEditVersion) post.editDraft = head.snapshot;
    }
    return { success: true, data: trash };
}

const checkTrashVersion = (post, rawData) => {
    if (!post || !isPostTrashed(post)) {
        return { success: false, error: '휴지통에서 글을 찾을 수 없습니다.', code: 'not_found' };
    }
    if (typeof rawData?.expectedDeletedAt !== 'string') {
        return { success: false, error: '휴지통의 최신 상태를 확인해 주세요.', code: 'precondition_required' };
    }
    if (rawData.expectedDeletedAt !== post.deletedAt) {
        return { success: false, error: '휴지통 상태가 변경되었습니다. 목록을 새로고침해 주세요.', code: 'edit_conflict' };
    }
    return null;
};

export async function restoreTrashedPostService(id, rawData = {}) {
    return runWithDataStoreLock(async () => {
        const posts = await readPostsWithViews();
        const existing = posts.find(post => post.id === id);
        const error = checkTrashVersion(existing, rawData);
        if (error) return error;
        if (isPostDeletionPending(existing)) {
            return { success: false, error: '영구삭제가 시작된 글은 복원할 수 없습니다. 영구삭제를 다시 시도해 주세요.', code: 'edit_conflict' };
        }
        // Never unexpectedly publish an old published/scheduled post on restore.
        const restored = { ...existing, status: 'draft', updatedAt: nextPostTimestamp(existing) };
        if (rawData.source === 'editing') {
            const head = await readRevisionHead(id);
            if (!existing.trashedEditVersion || head?.event !== 'editing'
                || head.savedAt !== existing.trashedEditVersion || head.snapshot?.id !== id) {
                return { success: false, error: '수정 초안을 확인할 수 없습니다. 휴지통을 새로고침해 주세요.', code: 'edit_conflict' };
            }
            // Keep the original URL reservation and counters on either restore.
            const { input } = buildRevisionRestoreInput(head.snapshot, existing);
            const { data, error: reason } = normalizePostData({
                ...input, slug: existing.slug, status: 'draft', scheduledAt: ''
            }, existing);
            if (reason) return { success: false, error: reason, code: 'validation_error' };
            Object.assign(restored, data);
        }
        delete restored.trashedEditVersion;
        delete restored.deletedAt;
        delete restored.scheduledAt;
        await writePosts(posts.map(post => post.id === id ? restored : post));
        return { success: true, data: restored };
    });
}

export async function permanentlyDeletePostService(id, rawData = {}) {
    return runWithDataStoreLock(async () => {
        const posts = await readPostsWithViews();
        const existing = posts.find(post => post.id === id);
        const error = checkTrashVersion(existing, rawData);
        if (error) return error;
        if (rawData.confirmTitle !== existing.title) {
            return { success: false, error: '영구삭제하려면 글 제목을 정확히 입력해 주세요.', code: 'validation_error' };
        }

        const pending = await beginPostDeletion(existing);
        await writePosts(posts.map(post => post.id === id ? pending : post));
        await completePostDeletionUnlocked(id);
        return { success: true };
    });
}
