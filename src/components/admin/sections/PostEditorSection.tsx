import React, { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Minimize2 } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import type { PostRevision, PostStatus } from '../../../data/blogData';
import type { PostDraft } from '../../../types/admin';
import type { CategoryTreeResult } from '../../../utils/categoryTree';
import PostCommandBar from '../post/PostCommandBar';
import PostEditorCanvas from '../post/PostEditorCanvas';
import PostEditorHeader from '../post/PostEditorHeader';
import { DEFAULT_CATEGORY } from '../../../utils/category';
import CategoryPicker from '../category/CategoryPicker';
import PostEditorMenu from '../post/PostEditorMenu';
import PostToolsPanel from '../post/PostToolsPanel';
import type { PostTool } from '../post/postTools';
import { EditorToolbar } from '../../editor/EditorToolbar';
import { useEditorToc } from '../../../hooks/useEditorToc';
import type { BrowserSaveStatus } from '../../../hooks/useAutosave';

export interface EditorHandlers {
  onTitleChange: (value: string) => void;
  onSave: (message?: string, statusOverride?: PostStatus) => Promise<boolean>;
  onDelete: () => void;
  onPublish: () => void;
  onRestoreRevision: (revisionId: string) => void;
  updateDraft: (patch: Partial<PostDraft>) => void;
  onTogglePreview: () => void;
  onLink: () => void;
}

export interface TagHandlers {
  onInputChange: (value: string) => void;
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void;
  onBlur: () => void;
  onRemove: (tag: string) => void;
}

export interface MediaHandlers {
  onToolbarUpload: () => void;
  onInsertImageUrl: () => void;
  onImageUpload: (file: File) => void;
  fileInputRef: React.RefObject<HTMLInputElement>;
  onCoverUpload?: (file: File) => Promise<void>;
  onSetCoverFromContent?: (src?: string) => void;
  uploadLocalImage?: (file: File) => Promise<{ url: string }>;
}

export interface UIState {
  notice: string;
  saving: boolean;
  activeId: string | null;
  tagInput: string;
  previewMode: boolean;
  uploadingImage: boolean;
  uploadError: string | null;
  isDirty: boolean;
  revisionsLoading?: boolean;
  restoringRevisionId?: string | null;
  onNoticeClick?: () => void;
  hasRestorableDraft?: boolean;
  autosaveUpdatedAt?: string | null;
  browserSaveStatus?: BrowserSaveStatus;
  browserSavedAt?: string | null;
  serverSavedAt?: string | null;
  onRestoreAutosave?: () => void;
  onDiscardAutosave?: () => void;
}

export interface EditorData {
  draft: PostDraft;
  categoryTree: CategoryTreeResult;
  revisions: PostRevision[];
  contentStats: { chars: number; words: number };
  currentCoverUrl?: string;
  editor: Editor | null;
}

interface PostEditorSectionProps {
  editorHandlers: EditorHandlers;
  tagHandlers: TagHandlers;
  mediaHandlers: MediaHandlers;
  uiState: UIState;
  data: EditorData;
  postListOpen?: boolean;
  focusMode?: boolean;
  onToggleFocus?: () => void;
  onTogglePostList?: () => void;
  onNewPost?: () => void;
}

const PostEditorSection: React.FC<PostEditorSectionProps> = ({
  editorHandlers,
  tagHandlers,
  mediaHandlers,
  uiState,
  data,
  postListOpen,
  focusMode = false,
  onToggleFocus,
  onTogglePostList,
  onNewPost
}) => {
  const [selectedTool, setSelectedTool] = useState<PostTool | null>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const toolbarRowRef = useRef<HTMLDivElement>(null);
  const toolbarRegionRef = useRef<HTMLDivElement>(null);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const { draft, categoryTree, revisions, contentStats, currentCoverUrl, editor } = data;
  const {
    notice,
    saving,
    activeId,
    tagInput,
    previewMode,
    uploadingImage,
    uploadError,
    isDirty,
    revisionsLoading,
    restoringRevisionId,
    onNoticeClick,
    hasRestorableDraft,
    autosaveUpdatedAt,
    browserSaveStatus,
    browserSavedAt,
    serverSavedAt,
    onRestoreAutosave,
    onDiscardAutosave
  } = uiState;
  const {
    onTitleChange,
    onSave,
    onDelete,
    onPublish,
    onRestoreRevision,
    updateDraft,
    onTogglePreview,
    onLink
  } = editorHandlers;
  const { onInputChange, onKeyDown, onBlur, onRemove } = tagHandlers;
  const {
    onToolbarUpload,
    onInsertImageUrl,
    onImageUpload,
    fileInputRef,
    onSetCoverFromContent,
    uploadLocalImage
  } = mediaHandlers;
  const { tocItems, handleTocLinkClick } = useEditorToc(editor);

  // The outline, revisions and image cleanup are occasional tools: one at a
  // time, beside the writing column, and never over the preview.
  const activeTool = previewMode ? null : selectedTool;

  // The top row sticks under the admin header and the action bar is pinned to
  // the bottom; both can wrap, so whatever sits between them follows their
  // measured heights instead of assuming one line each.
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const toolbarRow = toolbarRowRef.current;
    const actionBar = actionBarRef.current;
    if (!section || !toolbarRow || !actionBar) return;

    const syncOffsets = () => {
      const toolbarHeight = Math.ceil(toolbarRow.getBoundingClientRect().height);
      const actionHeight = Math.ceil(actionBar.getBoundingClientRect().height);
      if (toolbarHeight > 0) section.style.setProperty('--admin-post-command-offset', `${toolbarHeight}px`);
      if (actionHeight > 0) section.style.setProperty('--admin-post-action-offset', `${actionHeight}px`);
    };

    syncOffsets();
    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(syncOffsets)
      : null;
    resizeObserver?.observe(toolbarRow);
    resizeObserver?.observe(actionBar);
    window.addEventListener('resize', syncOffsets);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener('resize', syncOffsets);
    };
  }, []);

  useLayoutEffect(() => {
    if (toolbarRegionRef.current) {
      toolbarRegionRef.current.inert = previewMode;
    }
  }, [previewMode]);

  const autosaveLabel = (() => {
    if (!autosaveUpdatedAt) return '';
    const timestamp = new Date(autosaveUpdatedAt);
    if (Number.isNaN(timestamp.getTime())) return '';
    return timestamp.toLocaleString('ko-KR', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  })();

  const sideButtonClass = 'inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md text-xs text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] md:h-8';

  return (
    <div ref={sectionRef} className="mx-auto min-w-0 max-w-none pb-[calc(var(--admin-post-action-offset)+1rem)]">
      <div
        ref={toolbarRowRef}
        data-editor-top-edge
        className="sticky top-[var(--admin-header-offset)] z-30 border-b border-[color:var(--border)] bg-[var(--surface-overlay)] backdrop-blur"
      >
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-start gap-x-1 px-1 sm:px-3 md:flex-nowrap md:py-0.5">
          {onTogglePostList && (
            <button
              id="admin-post-list-toggle"
              type="button"
              onClick={onTogglePostList}
              aria-controls="admin-post-list-panel"
              aria-expanded={Boolean(postListOpen)}
              aria-label="글 목록"
              title={postListOpen ? '글 목록 접기' : '글 목록 열기'}
              className={`${sideButtonClass} mr-auto px-2.5 md:mr-0 ${postListOpen ? 'bg-[var(--surface-muted)]' : ''}`}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              글 목록
            </button>
          )}

          <div
            ref={toolbarRegionRef}
            className={`order-last min-w-0 basis-full border-t border-[color:var(--border)] md:order-none md:flex-1 md:basis-0 md:border-t-0 ${previewMode ? 'pointer-events-none opacity-60' : ''}`}
            aria-hidden={previewMode}
            data-testid="editor-toolbar-region"
          >
            <EditorToolbar
              editor={editor}
              onLink={onLink}
              onToolbarImageUpload={onToolbarUpload}
              onInsertImageUrl={onInsertImageUrl}
              uploadingImage={uploadingImage}
            />
          </div>

          <button
            type="button"
            data-testid="post-preview-toggle"
            onClick={onTogglePreview}
            aria-label={previewMode ? '편집' : '미리보기'}
            title={previewMode ? '편집' : '미리보기'}
            className={`${sideButtonClass} w-11 md:w-8 ${previewMode ? 'bg-[var(--surface-muted)]' : ''}`}
          >
            {previewMode ? <EyeOff size={15} /> : <Eye size={15} />}
          </button>
          {focusMode && onToggleFocus && (
            <button
              type="button"
              onClick={onToggleFocus}
              aria-label="집중 모드 끄기"
              aria-pressed
              title="집중 모드 끄기"
              className={`${sideButtonClass} bg-[var(--surface-muted)] px-2.5`}
            >
              <Minimize2 size={15} aria-hidden="true" />
              집중 해제
            </button>
          )}
          <PostEditorMenu
            activeId={activeId}
            saving={saving}
            previewMode={previewMode}
            focusMode={focusMode}
            activeTool={activeTool}
            revisionCount={revisions.length}
            onSelectTool={tool => setSelectedTool(current => (current === tool ? null : tool))}
            onToggleFocus={onToggleFocus}
            onNewPost={onNewPost}
            onDelete={onDelete}
          />
        </div>
      </div>

      <div className={`mx-auto grid min-w-0 max-w-[1500px] gap-4 px-3 ${activeTool ? 'lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div className="min-w-0">
          <PostEditorCanvas
            editor={editor}
            previewMode={previewMode}
            draft={draft}
            currentCoverUrl={currentCoverUrl}
            uploadError={uploadError}
            fileInputRef={fileInputRef}
            onImageUpload={onImageUpload}
            onSetCoverFromContent={onSetCoverFromContent}
            uploadLocalImage={uploadLocalImage}
          >
            <div className="mx-auto w-full max-w-[920px] px-0 pb-1 pt-3 sm:px-3 sm:pb-3 sm:pt-6 lg:px-6">
              <CategoryPicker
                categoryTree={categoryTree}
                value={draft.category}
                onChange={(category) => updateDraft({ category })}
                defaultOptionLabel={DEFAULT_CATEGORY}
                recentStorageKey="hamlog:admin:editor-categories"
                triggerClassName="flex h-8 w-full max-w-[260px] items-center justify-between border border-[color:var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--text-muted)] transition hover:border-[color:var(--accent)]"
                panelClassName="absolute left-0 top-full z-40 mt-2 w-[min(320px,calc(100vw-2rem))] rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-3 shadow-lg"
              />

              <PostEditorHeader
                title={draft.title}
                onTitleChange={onTitleChange}
              />
            </div>
          </PostEditorCanvas>

          {!previewMode && (
            <div className="mx-auto flex min-h-[54px] w-full max-w-[920px] items-end px-0 pb-7 pt-1 sm:px-3 lg:px-6">
              <div className="flex w-full flex-wrap items-center gap-2">
                {draft.tags.map(tag => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() => onRemove(tag)}
                    className="text-xs text-[var(--text-muted)] transition hover:text-red-500 dark:hover:text-red-300"
                    title="태그 삭제"
                  >
                    #{tag}
                  </button>
                ))}
                <input
                  value={tagInput}
                  onChange={event => onInputChange(event.target.value)}
                  onKeyDown={onKeyDown}
                  onBlur={onBlur}
                  placeholder="#태그입력"
                  className="min-w-[140px] flex-1 bg-transparent text-xs text-[var(--text-muted)] outline-none placeholder:text-[var(--text-muted)]"
                />
              </div>
            </div>
          )}

        </div>

        {activeTool && (
          <div className="order-first min-w-0 lg:order-none">
            <PostToolsPanel
              tool={activeTool}
              activeId={activeId}
              draft={draft}
              revisions={revisions}
              revisionsLoading={revisionsLoading}
              restoringRevisionId={restoringRevisionId}
              onRestoreRevision={onRestoreRevision}
              tocItems={tocItems}
              onTocLinkClick={handleTocLinkClick}
              onClose={() => setSelectedTool(null)}
            />
          </div>
        )}
      </div>

      <div
        ref={actionBarRef}
        data-editor-bottom-edge
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[color:var(--border)] bg-[var(--surface-overlay)] pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto max-w-[1500px] px-3 py-1.5">
          <PostCommandBar
            status={draft.status}
            saving={saving}
            isDirty={isDirty}
            contentStats={contentStats}
            notice={notice}
            onNoticeClick={onNoticeClick}
            hasRestorableDraft={hasRestorableDraft}
            autosaveLabel={autosaveLabel}
            browserSaveStatus={browserSaveStatus}
            browserSavedAt={browserSavedAt}
            serverSavedAt={serverSavedAt}
            onRestoreAutosave={onRestoreAutosave}
            onDiscardAutosave={onDiscardAutosave}
            onSave={() => void onSave('수동 저장되었습니다.')}
            onPublish={onPublish}
          />
        </div>
      </div>
    </div>
  );
};

export default PostEditorSection;
