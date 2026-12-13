import { useState, useCallback, useEffect, useRef } from 'react';
import type { PostDraft } from '../types/admin';
import type { Post, PostStatus } from '../data/blogData';
import type { SavePostInput } from '../api/postApi';
import { usePostStore } from '../store/postStore';
import { slugify } from '../utils/slugify';
import { hasDocumentContent, stripHtml } from '../utils/postContent';
import { getSavedSchedule, isPastScheduleChange, normalizePostStatus, PAST_SCHEDULE_MESSAGE } from '../utils/postStatus';
import { formatDateTimeLocal, toIsoDateTime } from '../utils/adminDate';
import { automaticSummary } from '../utils/editorText';
import { formatSiteDate } from '../utils/siteTime';
import { normalizeDraftCategory, DEFAULT_CATEGORY } from '../utils/category';
import { isAuthenticationError, usesAccess } from '../api/client';
import { parseAdminSection } from '../utils/adminSections';

const returnToAdminLogin = () => {
    const current = new URLSearchParams(window.location.search);
    const next = new URLSearchParams({
        section: parseAdminSection(current.get('section')),
        auth: 'required'
    });
    const postId = current.get('post');
    if (postId) next.set('post', postId);
    else next.set('new', '1');
    // The destination is always our admin route. Never accept a return URL or
    // redirect parameter from the page, even when a post ID resembles a URL.
    // The existing beforeunload/pagehide handlers flush browser recovery first.
    window.location.assign(`/admin?${next.toString()}`);
};

interface UsePostPersistenceProps {
    getCurrentDraft: () => PostDraft;
    getDraftBaseUpdatedAt: () => string | undefined;
    activeId: string | null;
    documentKey: string | null;
    onSaveSuccess: (post: Post, submittedDraft: PostDraft) => void;
    onDeleteSuccess: () => void;
    setNotice: (message: string) => void;
    isBusy?: (reportError: (message: string) => void) => boolean;
}

export const usePostPersistence = ({
    getCurrentDraft,
    getDraftBaseUpdatedAt,
    activeId,
    documentKey,
    onSaveSuccess,
    onDeleteSuccess,
    setNotice,
    isBusy
}: UsePostPersistenceProps) => {
    const [saving, setSaving] = useState(false);
    const savingRef = useRef(false);
    const mountedRef = useRef(true);
    const documentRef = useRef({ id: documentKey, generation: 0 });
    if (documentRef.current.id !== documentKey) {
        documentRef.current = { id: documentKey, generation: documentRef.current.generation + 1 };
    }
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; };
    }, []);

    const posts = usePostStore(state => state.posts);
    const addPost = usePostStore(state => state.addPost);
    const updatePost = usePostStore(state => state.updatePost);
    const deletePost = usePostStore(state => state.deletePost);

    const handleSave = useCallback(async (successMessage?: string, statusOverride?: PostStatus, reportError = setNotice) => {
        // State alone cannot guard two shortcuts fired before React commits a render.
        if (savingRef.current || isBusy?.(reportError)) return false;
        const document = documentRef.current;
        const isCurrentDocument = () => mountedRef.current && documentRef.current === document;
        const draft: PostDraft = JSON.parse(JSON.stringify(getCurrentDraft()));
        setNotice('');
        const title = draft.title.trim();
        const slug = slugify(draft.slug.trim() || title);
        const contentHtml = draft.contentHtml?.trim() || '';
        const contentText = stripHtml(contentHtml);
        const hasContentJson = hasDocumentContent(draft.contentJson);
        const status = normalizePostStatus(statusOverride ?? draft.status);
        const savedPost = activeId ? posts.find(p => p.id === activeId) : undefined;
        const saveEdit = Boolean(activeId && statusOverride === undefined && (savedPost?.status ?? status) !== 'draft');
        const savedTime = getSavedSchedule(savedPost);
        // Preserve seconds when an existing minute-precision field was not edited.
        const scheduledAtIso = status === 'scheduled' && draft.scheduledAt
            ? savedTime && formatDateTimeLocal(savedTime) === draft.scheduledAt ? savedTime : toIsoDateTime(draft.scheduledAt)
            : '';

        if (!title) {
            reportError('제목을 입력하세요.');
            return false;
        }

        if (!slug) {
            reportError('슬러그를 입력하세요.');
            return false;
        }

        if (!saveEdit && status !== 'draft' && !contentText && !hasContentJson) {
            reportError('본문 내용을 입력하세요.');
            return false;
        }

        if (!saveEdit && status === 'scheduled' && !scheduledAtIso) {
            reportError('예약 발행 날짜를 입력하세요.');
            return false;
        }

        if (!saveEdit && status === 'scheduled' && isPastScheduleChange(scheduledAtIso, savedTime)) {
            reportError(PAST_SCHEDULE_MESSAGE);
            return false;
        }

        const slugTaken = posts.some(p => p.slug === slug && p.id !== activeId);
        if (slugTaken && !saveEdit) {
            reportError('슬러그가 이미 존재합니다.');
            return false;
        }

        const order = Number(draft.seriesOrder);
        if (draft.series.trim() && draft.seriesOrder && (!Number.isSafeInteger(order) || order < 1)) {
            reportError('시리즈 순서는 1 이상의 정수로 입력해 주세요.');
            return false;
        }

        const tags = draft.tags
            .map(tag => tag.trim())
            .filter(Boolean)
            .filter((tag, index, list) => list.indexOf(tag) === index);

        const seoKeywords = draft.seoKeywords
            .split(',')
            .map(keyword => keyword.trim())
            .filter(Boolean);
        const seo = {
            title: draft.seoTitle.trim() || undefined,
            description: draft.seoDescription.trim() || undefined,
            ogImage: draft.seoOgImage.trim() || undefined,
            canonicalUrl: draft.seoCanonicalUrl.trim() || undefined,
            keywords: seoKeywords.length ? seoKeywords : undefined
        };
        const publishedAt =
            status === 'scheduled' && scheduledAtIso
                ? formatSiteDate(new Date(scheduledAtIso))
                : draft.publishedAt || formatSiteDate();

        let expectedUpdatedAt = activeId ? getDraftBaseUpdatedAt() : undefined;
        if (activeId && expectedUpdatedAt === undefined) {
            const verifiedPost = posts.find(post => post.id === activeId);
            if (!verifiedPost || usePostStore.getState().loadedMode !== 'full') {
                reportError('임시 저장본의 기준 버전을 확인할 수 없습니다. 최신 서버 저장본을 불러온 뒤 다시 확인해 주세요.');
                return false;
            }
            const confirmed = window.confirm('이 임시 저장본에는 서버 기준 버전 정보가 없습니다. 저장하면 현재 확인한 서버 저장본을 복구한 내용으로 교체합니다. 최신 내용을 검토했으며 덮어쓰시겠습니까?');
            if (!confirmed) {
                reportError('서버 저장을 취소했습니다. 복구한 내용은 편집기에 유지됩니다.');
                return false;
            }
            // Only an explicit overwrite choice may adopt this known server
            // version. A later concurrent edit still fails the server lock.
            expectedUpdatedAt = verifiedPost.updatedAt ?? '';
        }

        const payload: SavePostInput = {
            slug,
            title,
            summary: draft.summary.trim() || automaticSummary(draft),
            autoSummary: !draft.summary.trim(),
            category: normalizeDraftCategory(draft.category, DEFAULT_CATEGORY),
            contentJson: draft.contentJson,
            contentHtml: hasContentJson ? undefined : contentHtml,
            publishedAt,
            tags,
            // The server keeps a field it does not receive, so a cleared value
            // must be sent as empty (an empty SEO object clears every SEO field).
            series: draft.series.trim(),
            seriesOrder: draft.series.trim() ? order : 0,
            featured: draft.featured,
            cover: draft.cover.trim(),
            status,
            scheduledAt: status === 'scheduled' ? scheduledAtIso || undefined : '',
            seo:
                seo.title || seo.description || seo.ogImage || seo.canonicalUrl || seo.keywords
                    ? seo
                    : {},
            sections: []
        };

        savingRef.current = true;
        setSaving(true);
        try {
            let saved: Post;
            if (activeId) {
                if (expectedUpdatedAt === undefined) {
                    throw new Error('현재 저장본의 버전을 확인한 뒤 저장해 주세요.');
                }
                saved = await updatePost(activeId, {
                    ...payload, expectedUpdatedAt,
                    ...(saveEdit ? { editAction: 'save' as const } : statusOverride ? { editAction: 'apply' as const } : {})
                });
            } else {
                saved = await addPost(payload);
            }

            // Saving still updates the store, but must never navigate back to an old
            // document or overwrite the draft that the user switched to.
            if (!isCurrentDocument()) return false;

            const fallbackMessage = activeId ? '글이 저장되었습니다.' : '새 글이 생성되었습니다.';
            setNotice(saved.editDraft ? '수정 초안을 저장했습니다. 공개 내용과 예약은 그대로입니다.' : successMessage ?? fallbackMessage);

            // Notify Parent
            onSaveSuccess(saved, draft);
            return true;

        } catch (error) {
            if (!isCurrentDocument()) return false;
            if (!usesAccess() && isAuthenticationError(error)) {
                returnToAdminLogin();
                return false;
            }

            reportError(error instanceof Error && error.message ? error.message : '저장에 실패했습니다.');
            return false;
        } finally {
            savingRef.current = false;
            if (mountedRef.current) setSaving(false);
        }
    }, [getCurrentDraft, getDraftBaseUpdatedAt, posts, activeId, updatePost, addPost, onSaveSuccess, setNotice, isBusy]);

    const discardEdit = async () => {
        if (!activeId || savingRef.current || isBusy?.(setNotice)) return;
        const expectedUpdatedAt = getDraftBaseUpdatedAt();
        if (expectedUpdatedAt === undefined) return setNotice('기준 버전을 확인할 수 없습니다.');
        if (!window.confirm('수정 초안과 저장하지 않은 입력을 버리고 원래 글로 돌아갈까요? 저장한 초안은 리비전에 남습니다.')) return;
        const document = documentRef.current;
        const before = getCurrentDraft();
        savingRef.current = true;
        setSaving(true);
        try {
            const original = await updatePost(activeId, { expectedUpdatedAt, editAction: 'discard' });
            if (!mountedRef.current || document !== documentRef.current) return;
            setNotice('수정 초안을 폐기했습니다.');
            onSaveSuccess(original, before);
        } catch (error) {
            if (mountedRef.current && document === documentRef.current) {
                setNotice(error instanceof Error ? error.message : '초안을 폐기하지 못했습니다.');
            }
        } finally {
            savingRef.current = false;
            if (mountedRef.current) setSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!activeId || savingRef.current || isBusy?.(setNotice)) return;
        const document = documentRef.current;
        const isCurrentDocument = () => mountedRef.current && documentRef.current === document;
        const draft = getCurrentDraft();
        const confirmed = window.confirm(`"${draft.title}" 글을 휴지통으로 이동할까요? 공개 화면에서 숨겨지며 나중에 초안으로 복원할 수 있습니다. 저장하지 않은 입력은 서버 복원본에 포함되지 않습니다.`);
        if (!confirmed) return;

        savingRef.current = true;
        setSaving(true);
        try {
            const base = getDraftBaseUpdatedAt();
            if (base === undefined) throw new Error('기준 버전이 없는 복구본입니다. 최신 글을 확인한 뒤 삭제해 주세요.');
            await deletePost(activeId, base);
            if (!isCurrentDocument()) return;
            setNotice('글을 휴지통으로 이동했습니다.');
            onDeleteSuccess();
        } catch (error) {
            if (!isCurrentDocument()) return;
            if (!usesAccess() && isAuthenticationError(error)) {
                returnToAdminLogin();
                return;
            }

            if (error instanceof Error && error.message) {
                setNotice(error.message);
            } else {
                setNotice('삭제에 실패했습니다.');
            }
        } finally {
            savingRef.current = false;
            if (mountedRef.current) setSaving(false);
        }
    };

    return {
        handleSave,
        handleDelete,
        discardEdit,
        saving,
        savingRef
    };
};
