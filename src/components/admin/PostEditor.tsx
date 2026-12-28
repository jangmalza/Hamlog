
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Editor } from '@tiptap/react';
import { useWritingPosition } from '../../hooks/useWritingPosition';
import { useTiptapEditor } from '../../hooks/useTiptapEditor';
import PostEditorSection from './sections/PostEditorSection';
import { useEditorImageControls } from '../../hooks/useEditorImageControls';
import { isReauthenticating, protectInput, takeResume } from '../../api/accessSession';
import { uploadLocalImage } from '../../api/uploadApi';
import type { Post } from '../../data/blogData';
import type { CategoryTreeResult } from '../../utils/categoryTree';
import { usePostForm, toDraft } from '../../hooks/usePostForm';
import { isRecoveryPromptNotice, useAutosave } from '../../hooks/useAutosave';
import { usePostPersistence } from '../../hooks/usePostPersistence';
import { usePostRevisions } from '../../hooks/usePostRevisions';
import { usePostEditorShortcuts } from '../../hooks/usePostEditorShortcuts';
import { usePostEditorActions } from '../../hooks/usePostEditorActions';
import { usePostStore } from '../../store/postStore';
import PublishDialog from './post/PublishDialog';
import {
    normalizeContentHtmlForDirtyCheck,
    normalizeContentJsonForDirtyCheck
} from '../../utils/postContent';
import { closeEditorOverlays } from '../../utils/editorOverlays';
import { articleStats, automaticSummary } from '../../utils/editorText';
import { slugify } from '../../utils/slugify';
import { getSavedSchedule } from '../../utils/postStatus';
import { getEditorContentSnapshot } from '../../editor/utils/editorContentSnapshot';

const MAX_UPLOAD_MB = 8;

const serializeDraftForDirtyCheck = (draft: ReturnType<typeof toDraft>) => JSON.stringify({
    title: draft.title,
    slug: draft.slug,
    summary: draft.summary,
    category: draft.category,
    contentJson: normalizeContentJsonForDirtyCheck(draft.contentJson),
    contentHtml: normalizeContentHtmlForDirtyCheck(draft.contentHtml),
    publishedAt: draft.publishedAt,
    tags: draft.tags,
    series: draft.series,
    seriesOrder: draft.seriesOrder,
    featured: draft.featured,
    cover: draft.cover,
    status: draft.status,
    scheduledAt: draft.scheduledAt,
    seoTitle: draft.seoTitle,
    seoDescription: draft.seoDescription,
    seoOgImage: draft.seoOgImage,
    seoCanonicalUrl: draft.seoCanonicalUrl,
    seoKeywords: draft.seoKeywords
});

interface PostEditorProps {
    post: Post | null;
    now: number;
    requestedPostId: string | null;
    onCancelledUpload?: (message: string) => void;
    onSaveSuccess: (post: Post) => void;
    onDeleteSuccess: () => void;
    categoryTree: CategoryTreeResult;
    onLoadCategories: () => void | Promise<void>;
    onDirtyChange?: (dirty: boolean) => void;
    postListOpen?: boolean;
    focusMode?: boolean;
    onToggleFocus?: () => void;
    onTogglePostList?: () => void;
    onNewPost?: () => void;
}

const PostEditor: React.FC<PostEditorProps> = ({
    post,
    now,
    requestedPostId,
    onCancelledUpload,
    onSaveSuccess,
    onDeleteSuccess,
    categoryTree,
    onLoadCategories,
    onDirtyChange,
    postListOpen,
    focusMode,
    onToggleFocus,
    onTogglePostList,
    onNewPost
}) => {
    const activeId = post?.id || null;
    const applyConfirmedPost = usePostStore(state => state.applyConfirmedPost);
    const posts = usePostStore(state => state.posts);

    // 1. Form Logic (extracted)
    const {
        draft,
        editorDocumentKey,
        setDraft,
        getCurrentDraft,
        getDraftBaseUpdatedAt,
        restoreDraftBaseUpdatedAt,
        acceptDraftBaseline,
        acceptSavedPost,
        tagInput,
        setTagInput,
        updateDraft,
        handleTitleChange,
        removeTag,
        handleTagKeyDown,
        handleTagBlur
    } = usePostForm(post);

    const [resumedMarkdown, setResumedMarkdown] = useState<string>();
    const [notice, setNotice] = useState('');
    const [previewMode, setPreviewMode] = useState(false);
    const publishBaseline = useRef<ReturnType<typeof toDraft> | null>(null);
    const [publishDialogOpen, setPublishDialogOpen] = useState(false);
    const [publishStatus, setPublishStatus] = useState(draft.status);
    const [publishError, setPublishError] = useState('');
    const editorRef = useRef<Editor | null>(null);
    const previewToggleTimeoutRef = useRef<number | null>(null);
    const preserveNoticeOnPostChangeRef = useRef(false);
    const isSaveBusyRef = useRef<() => boolean>(() => false);
    const loadDraftSnapshot = useCallback(() => toDraft(post || undefined), [post]);

    // Reset post-scoped UI before autosave checks can surface a restorable draft notice.
    useEffect(() => {
        if (preserveNoticeOnPostChangeRef.current) {
            preserveNoticeOnPostChangeRef.current = false;
        } else {
            setNotice('');
        }
        setPreviewMode(false);
    }, [post]);

    useEffect(() => {
        publishBaseline.current = null;
        setPublishDialogOpen(false);
    }, [requestedPostId]);

    // 2. Auto-save Logic (extracted)
    const {
        handleRestoreAutosave,
        preserveForAccess,
        discardAutosave,
        hasRestorableDraft,
        autosaveUpdatedAt,
        browserSaveStatus,
        browserSavedAt,
        reconcileSavedDraft
    } = useAutosave({
        activeId,
        draft,
        setDraft,
        setNotice,
        onLoadDraft: loadDraftSnapshot,
        getDraftBaseUpdatedAt,
        restoreDraftBaseUpdatedAt
    });

    const recoveryKey = `hamlog_draft_${activeId || 'new'}`;
    useEffect(() => protectInput(record => {
        const savedAt = preserveForAccess(getCurrentDraft());
        if (savedAt === false) return false;
        record.post = { key: recoveryKey, savedAt, tag: tagInput, base: getDraftBaseUpdatedAt() };
        if (publishDialogOpen && publishBaseline.current) {
            const { contentJson, contentHtml, ...before } = publishBaseline.current;
            void contentJson;
            void contentHtml;
            record.publish = { status: publishStatus, before };
        }
        return true;
    }), [preserveForAccess, getCurrentDraft, getDraftBaseUpdatedAt, recoveryKey, tagInput, publishDialogOpen, publishStatus]);

    useEffect(() => {
        // Let the normal recovery reader establish ownership of the local copy first.
        const timer = window.setTimeout(() => {
            const resume = takeResume(recoveryKey);
            if (!resume?.post) return;
            const { savedAt, tag, base } = resume.post;
            if (typeof resume.markdown === 'string') setResumedMarkdown(resume.markdown);
            if (base !== getDraftBaseUpdatedAt() || (savedAt && !handleRestoreAutosave(savedAt))) return;
            if (tag) setTagInput(current => current || tag);
            if (resume.publish) {
                const { contentJson, contentHtml } = getCurrentDraft();
                publishBaseline.current = { ...resume.publish.before, contentHtml, contentJson };
                setPublishStatus(resume.publish.status);
                setPublishError('재인증을 마쳤습니다. 설정을 확인한 뒤 다시 저장해 주세요.');
                setPublishDialogOpen(true);
            }
        }, 0);
        return () => window.clearTimeout(timer);
    }, [recoveryKey, handleRestoreAutosave, setTagInput, getDraftBaseUpdatedAt, getCurrentDraft]);

    const {
        revisions,
        revisionsLoading,
        restoringRevisionId,
        restoringRef,
        loadRevisions,
        handleRestoreRevision
    } = usePostRevisions({
        activeId,
        expectedUpdatedAt: getDraftBaseUpdatedAt(),
        isBusy: useCallback(() => {
            if (hasRestorableDraft) {
                setNotice('브라우저 임시 저장본을 먼저 복구하거나 삭제해 주세요.');
                return true;
            }
            return isSaveBusyRef.current();
        }, [hasRestorableDraft]),
        captureRestoreGuard: useCallback(() => {
            const before = getCurrentDraft();
            return () => getCurrentDraft() === before;
        }, [getCurrentDraft]),
        setNotice,
        onRestoreWithoutApply: useCallback((restoredPost: Post) => {
            acceptDraftBaseline(restoredPost);
            applyConfirmedPost(restoredPost);
        }, [acceptDraftBaseline, applyConfirmedPost]),
        onAfterRestore: useCallback((restoredPost: Post) => {
            const result = acceptSavedPost(restoredPost, getCurrentDraft());
            reconcileSavedDraft({ previousId: activeId, savedId: restoredPost.id, ...result });
            preserveNoticeOnPostChangeRef.current = true;
            applyConfirmedPost(restoredPost);
            onSaveSuccess(restoredPost);
            onDirtyChange?.(false);
        }, [acceptSavedPost, getCurrentDraft, reconcileSavedDraft, activeId, applyConfirmedPost, onSaveSuccess, onDirtyChange])
    });

    const {
        fileInputRef,
        pendingUploads,
        uploadingImage,
        uploadError,
        uploadValidatedImage,
        uploadImageToEditor,
        handlePaste,
        handleDrop,
        handleToolbarImageUpload,
        handleInsertImageUrl
    } = useEditorImageControls({
        editorRef,
        documentKeyRef: editorDocumentKey,
        maxUploadMb: MAX_UPLOAD_MB,
        onCancelledUpload,
        uploadLocalImage
    });

    // 3. Persistence Logic (extracted)
    const {
        handleSave,
        handleDelete,
        discardEdit,
        saving,
        savingRef,
    } = usePostPersistence({
        getCurrentDraft,
        getDraftBaseUpdatedAt,
        activeId,
        documentKey: requestedPostId,
        isBusy: useCallback((reportError: (message: string) => void) => {
            if (hasRestorableDraft) {
                reportError('브라우저 임시 저장본을 먼저 복구하거나 삭제해 주세요.');
                return true;
            }
            // A private draft can be saved while a body image uploads. Public
            // changes and the publish sheet must wait for every upload.
            if (pendingUploads.current && (publishBaseline.current || getCurrentDraft().status !== 'draft')) {
                reportError('이미지 업로드가 끝난 뒤 저장해 주세요.');
                return true;
            }
            if (restoringRef.current) {
                reportError('수정 이력 적용이 끝난 뒤 다시 시도해 주세요.');
                return true;
            }
            return false;
        }, [hasRestorableDraft, restoringRef, pendingUploads, getCurrentDraft]),
        onSaveSuccess: useCallback((savedPost: Post, submittedDraft: ReturnType<typeof toDraft>) => {
            const result = acceptSavedPost(savedPost, submittedDraft);
            if (result.hasNewerChanges) {
                setNotice('저장 요청한 내용은 서버에 저장했습니다. 이후 입력한 변경사항은 아직 서버에 저장되지 않았습니다.');
            }
            // Recovery errors take precedence over the normal save notice.
            reconcileSavedDraft({ previousId: activeId, savedId: savedPost.id, ...result });
            preserveNoticeOnPostChangeRef.current = true;
            onSaveSuccess(savedPost);
            onDirtyChange?.(result.hasNewerChanges);
            void loadRevisions(savedPost.id);
            void onLoadCategories();
        }, [acceptSavedPost, reconcileSavedDraft, activeId, onSaveSuccess, onDirtyChange, loadRevisions, onLoadCategories]),
        onDeleteSuccess,
        setNotice
    });
    isSaveBusyRef.current = () => savingRef.current;

    const editor = useTiptapEditor({
        editorDocumentKey: editorDocumentKey.current,
        contentJson: draft.contentJson,
        contentHtml: draft.contentHtml || '',
        setDraft,
        handlePaste,
        handleDrop
    });

    const baselineDraftKey = useMemo(
        () => serializeDraftForDirtyCheck(toDraft(post || undefined)),
        [post]
    );
    const currentDraftKey = useMemo(
        () => serializeDraftForDirtyCheck(draft),
        [draft]
    );
    const publishSlugTaken = useMemo(() => {
        const slug = slugify(draft.slug.trim() || draft.title.trim());
        return Boolean(slug && posts.some(item => item.slug === slug && item.id !== activeId));
    }, [activeId, draft.slug, draft.title, posts]);
    const isDirty = currentDraftKey !== baselineDraftKey;

    useEffect(() => {
        editorRef.current = editor;
    }, [editor]);

    useEffect(() => {
        onDirtyChange?.(isDirty);
    }, [isDirty, onDirtyChange]);

    useEffect(() => {
        return () => {
            onDirtyChange?.(false);
        };
    }, [onDirtyChange]);

    useEffect(() => {
        if (!isDirty) return;

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            if (isReauthenticating()) return;
            event.preventDefault();
            event.returnValue = '';
        };

        window.addEventListener('beforeunload', handleBeforeUnload);
        return () => window.removeEventListener('beforeunload', handleBeforeUnload);
    }, [isDirty]);

    const cancelPendingPreview = useCallback(() => {
        if (previewToggleTimeoutRef.current === null) return;
        window.clearTimeout(previewToggleTimeoutRef.current);
        previewToggleTimeoutRef.current = null;
    }, []);

    useEffect(() => cancelPendingPreview, [cancelPendingPreview]);

    const togglePreviewMode = useCallback(() => {
        closeEditorOverlays();
        cancelPendingPreview();

        if (!previewMode) {
            editor?.commands.blur();
            previewToggleTimeoutRef.current = window.setTimeout(() => {
                setPreviewMode(true);
                previewToggleTimeoutRef.current = null;
                document.querySelector<HTMLButtonElement>('[data-testid="post-preview-toggle"]')?.focus();
            }, 0);
            return;
        }

        setPreviewMode(false);
        window.requestAnimationFrame(() => {
            document.querySelector<HTMLButtonElement>('[data-testid="post-preview-toggle"]')?.focus();
        });
    }, [cancelPendingPreview, editor, previewMode]);

    // Sync editor content when draft changes
    useEffect(() => {
        // StrictMode can replay this effect with an instance Tiptap has already
        // disposed while its replacement is waiting for the next render.
        if (!editor || editor.isDestroyed) return;
        const editorSnapshot = getEditorContentSnapshot(editor);
        if (draft.contentJson && draft.contentJson === editorSnapshot.contentJson) return;
        if (draft.contentJson) {
            const editorContentKey = editorSnapshot.contentJsonKey;
            if (editorContentKey !== JSON.stringify(draft.contentJson)) {
                editor.commands.setContent(draft.contentJson, { emitUpdate: false });
            }
            return;
        }

        const safeHtml = draft.contentHtml?.trim() ? draft.contentHtml : '';
        if (editorSnapshot.contentHtml !== safeHtml) {
            editor.commands.setContent(safeHtml, { emitUpdate: false });
        }
    }, [editor, activeId, draft.contentHtml, draft.contentJson]);

    useWritingPosition(editor, activeId, previewMode || hasRestorableDraft || publishDialogOpen);

    const { contentHtml, contentJson } = draft;
    const contentStats = useMemo(() => articleStats({ contentJson, contentHtml }), [contentJson, contentHtml]);
    const suggestedSummary = useMemo(() => automaticSummary({ contentJson, contentHtml }), [contentJson, contentHtml]);
    const seriesNames = useMemo(() => Array.from(new Set(posts.flatMap(item => item.series ? [item.series] : []))).sort(), [posts]);

    const handleImageUpload = async (file: File) => {
        await uploadImageToEditor(file);
    };
    const { handleCoverUpload, handleSetCoverFromContent, handleLink } = usePostEditorActions({
        editor,
        updateDraft,
        setNotice,
        uploadImage: uploadValidatedImage
    });

    const openPublishDialog = useCallback(() => {
        if (hasRestorableDraft) {
            setNotice('브라우저 임시 저장본을 먼저 복구하거나 삭제해 주세요.');
            return;
        }
        closeEditorOverlays();
        cancelPendingPreview();
        editor?.commands.blur();
        setPreviewMode(false);
        if (pendingUploads.current) {
            setNotice('이미지 업로드가 끝난 뒤 발행 설정을 열어 주세요.');
            return;
        }
        // Keyboard shortcuts do not cause the blur that normally commits a tag.
        handleTagBlur();
        publishBaseline.current = getCurrentDraft();
        setPublishStatus(draft.status);
        setPublishError('');
        setPublishDialogOpen(true);
    }, [cancelPendingPreview, draft.status, editor, hasRestorableDraft, getCurrentDraft, pendingUploads, handleTagBlur]);

    const closePublishDialog = useCallback((implicit = false) => {
        if (savingRef.current || pendingUploads.current) return;
        const before = publishBaseline.current;
        if (before) {
            // Roll back sheet fields only. Keep body changes from the editor.
            const current = getCurrentDraft();
            const rollback = { ...before, title: current.title, contentJson: current.contentJson, contentHtml: current.contentHtml };
            if (implicit && (tagInput.trim() || publishStatus !== before.status ||
                serializeDraftForDirtyCheck(current) !== serializeDraftForDirtyCheck(rollback)) &&
                !window.confirm('발행 설정에서 변경한 내용을 버리고 닫을까요?')) return;
            setDraft(rollback);
            setTagInput('');
            setNotice('');
        }
        publishBaseline.current = null;
        setPublishDialogOpen(false);
    }, [getCurrentDraft, pendingUploads, savingRef, setDraft, setTagInput, publishStatus, tagInput]);

    const confirmPublishDialog = useCallback(async () => {
        if (savingRef.current) return;
        setPublishError('');
        handleTagBlur();
        const saved = await handleSave(
            publishStatus === 'published'
                ? '발행되었습니다.'
                : publishStatus === 'scheduled'
                    ? '예약 저장되었습니다.'
                    : '비공개로 저장되었습니다.',
            publishStatus,
            setPublishError
        );
        if (saved) {
            publishBaseline.current = null;
            setPublishDialogOpen(false);
        }
    }, [handleSave, handleTagBlur, publishStatus, savingRef]);

    const saveWithTags = useCallback((message?: string) => {
        handleTagBlur();
        return handleSave(message);
    }, [handleSave, handleTagBlur]);

    usePostEditorShortcuts({
        onSaveDraft: () => { void saveWithTags('초안으로 저장되었습니다.'); },
        onSave: () => {
            void saveWithTags('수동 저장되었습니다.');
        },
        onPublish: openPublishDialog,
        onTogglePreview: togglePreviewMode
    });

    const groupedProps = {
        editorHandlers: {
            onTitleChange: handleTitleChange,
            onSave: saveWithTags,
            onMarkdownClosed: () => setResumedMarkdown(undefined),
            onDelete: () => void handleDelete(),
            onDiscardEdit: post?.editDraft ? () => void discardEdit() : undefined,
            onPublish: openPublishDialog,
            onRestoreRevision: (revisionId: string) => void handleRestoreRevision(revisionId),
            updateDraft,
            onTogglePreview: togglePreviewMode,
            onLink: handleLink
        },
        tagHandlers: {
            onInputChange: setTagInput,
            onKeyDown: handleTagKeyDown,
            onBlur: handleTagBlur,
            onRemove: removeTag
        },
        mediaHandlers: {
            onToolbarUpload: handleToolbarImageUpload,
            onInsertImageUrl: handleInsertImageUrl,
            onImageUpload: (file: File) => void handleImageUpload(file),
            fileInputRef,
            onCoverUpload: handleCoverUpload,
            onSetCoverFromContent: handleSetCoverFromContent,
            uploadLocalImage: uploadValidatedImage
        },
        uiState: {
            notice,
            saving,
            activeId,
            tagInput,
            previewMode,
            uploadingImage,
            schedulePublished: post?.status === 'scheduled' && Boolean(post.scheduledAt && Date.parse(post.scheduledAt) <= now),
            uploadError,
            isDirty,
            revisionsLoading,
            restoringRevisionId,
            onNoticeClick: hasRestorableDraft && isRecoveryPromptNotice(notice) ? () => handleRestoreAutosave() : undefined,
            hasRestorableDraft,
            autosaveUpdatedAt,
            browserSaveStatus,
            browserSavedAt,
            serverSavedAt: post?.updatedAt || null,
            onRestoreAutosave: () => handleRestoreAutosave(),
            onDiscardAutosave: discardAutosave
        },
        data: {
            draft,
            resumedMarkdown,
            categoryTree,
            revisions,
            contentStats,
            currentCoverUrl: draft.cover,
            suggestedSummary,
            seriesNames,
            editor
        }
    };

    return (
        <>
            <PostEditorSection
                {...groupedProps}
                postListOpen={postListOpen}
                focusMode={focusMode}
                onToggleFocus={onToggleFocus}
                onTogglePostList={onTogglePostList}
                onNewPost={onNewPost}
            />
            <PublishDialog
                open={publishDialogOpen}
                draft={draft}
                categoryTree={categoryTree}
                status={publishStatus}
                slugTaken={publishSlugTaken}
                savedScheduledAt={getSavedSchedule(post)}
                saving={saving}
                uploading={uploadingImage}
                seriesNames={seriesNames}
                suggestedSummary={suggestedSummary}
                editingLive={Boolean(post && post.status !== 'draft')}
                error={publishError || (publishDialogOpen ? uploadError : '')}
                tagInput={tagInput}
                onTagInputChange={setTagInput}
                onTagKeyDown={handleTagKeyDown}
                onTagBlur={handleTagBlur}
                onRemoveTag={removeTag}
                onUpdateDraft={updateDraft}
                onClose={closePublishDialog}
                onKeepDraft={() => {
                    handleTagBlur();
                    publishBaseline.current = null;
                    setPublishDialogOpen(false);
                    setNotice('편집기에만 적용했습니다. 서버에는 아직 저장하지 않았습니다.');
                }}
                onStatusChange={setPublishStatus}
                onConfirm={confirmPublishDialog}
                onCoverUpload={handleCoverUpload}
            />
        </>
    );
};

export default PostEditor;
