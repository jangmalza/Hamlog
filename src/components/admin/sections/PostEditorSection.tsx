import React, { useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArrowLeft, Eye, EyeOff, Minimize2, PanelsTopLeft, Plus, Maximize2 } from 'lucide-react';
import type { Editor } from '@tiptap/react';
import type { PostRevision, PostStatus } from '../../../data/blogData';
import type { PostDraft } from '../../../types/admin';
import type { CategoryTreeResult } from '../../../utils/categoryTree';
import WritingTools, { type Tool } from '../post/WritingTools';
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
  onMarkdownClosed: () => void;
  onTitleChange: (value: string) => void;
  onSave: (message?: string, statusOverride?: PostStatus) => Promise<boolean>;
  onDelete: () => void;
  onDiscardEdit?: () => void;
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
  schedulePublished: boolean;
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
  resumedMarkdown?: string;
  draft: PostDraft;
  categoryTree: CategoryTreeResult;
  revisions: PostRevision[];
  contentStats: { chars: number; words: number; minutes: number };
  suggestedSummary: string;
  seriesNames: string[];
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
  const [writingTools, setWritingTools] = useState<Tool | 'all' | null>(null);
  const [params] = useSearchParams();
  const [selectedTool, setSelectedTool] = useState<PostTool | null>(() => params.get('history') === '1' ? 'revisions' : null);
  const sectionRef = useRef<HTMLDivElement>(null);
  const toolbarRowRef = useRef<HTMLDivElement>(null);
  const toolbarRegionRef = useRef<HTMLDivElement>(null);
  const actionBarRef = useRef<HTMLDivElement>(null);
  const { draft, categoryTree, revisions, contentStats, currentCoverUrl, editor, suggestedSummary, seriesNames } = data;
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

  useLayoutEffect(() => { setWritingTools(null); }, [activeId]);

  const sideButtonClass = 'inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-md text-xs text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] md:h-8';

  return (
    <div ref={sectionRef} className="flex min-h-[calc(100dvh-var(--admin-header-offset))] min-w-0 flex-col pb-[var(--admin-post-action-offset)]">
      <div
        ref={toolbarRowRef}
        data-editor-top-edge
        className="sticky top-[var(--admin-header-offset)] z-30 shrink-0 border-b border-[color:var(--border)] bg-[var(--surface-overlay)] backdrop-blur"
      >
        <div className="mx-auto flex max-w-[1500px] flex-wrap items-start gap-x-1 px-1 sm:px-3 lg:py-1">
          {onTogglePostList && (
            <button
              id="admin-post-list-toggle"
              type="button"
              onClick={onTogglePostList}
              aria-controls="admin-post-list-panel"
              aria-expanded={Boolean(postListOpen)}
              aria-label="글 목록"
              title={postListOpen ? '글 목록 접기' : '글 목록 열기'}
              className={`${sideButtonClass} mr-auto px-2 ${postListOpen ? 'bg-[var(--surface-muted)]' : ''}`}
            >
              <ArrowLeft size={15} aria-hidden="true" />
              글 목록
            </button>
          )}

          {activeId && !focusMode && onNewPost && (
            <button type="button" onClick={onNewPost} disabled={saving}
              className={`${sideButtonClass} hidden px-2 lg:inline-flex`}><Plus size={15} />새 글</button>
          )}
          <div
            ref={toolbarRegionRef}
            className={`order-last min-w-0 basis-full border-t border-[color:var(--border)] xl:order-none xl:flex-1 xl:basis-0 xl:border-t-0 ${previewMode ? 'hidden' : ''}`}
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

          {!previewMode && <div className="hidden items-center gap-1 xl:flex">
            {(['마크다운', '글 템플릿', '이미지 보관함'] as const).map(tool =>
              <button key={tool} type="button" className={`${sideButtonClass} px-2`} disabled={!editor || uploadingImage || saving}
                onClick={() => setWritingTools(tool)}>{tool}</button>)}
          </div>}
          {!previewMode && <button type="button" disabled={!editor || uploadingImage || saving}
            className={`${sideButtonClass} px-2 text-[var(--accent-strong)]`} onClick={() => setWritingTools('all')}>
            <PanelsTopLeft size={16} aria-hidden="true" />작성 도구
          </button>}
          <button
            type="button"
            data-testid="post-preview-toggle"
            onClick={onTogglePreview}
            aria-label={previewMode ? '편집' : '미리보기'}
            title={previewMode ? '편집' : '미리보기'}
            className={`${sideButtonClass} px-2 ${previewMode ? 'bg-[var(--surface-muted)]' : ''}`}
          >
            {previewMode ? <EyeOff size={15} /> : <Eye size={15} />}
            <span className="hidden min-[360px]:inline">{previewMode ? '편집' : '미리보기'}</span>
          </button>
          {!focusMode && onToggleFocus && (
            <button type="button" onClick={onToggleFocus} className={`${sideButtonClass} hidden px-2 sm:inline-flex`} aria-label="집중 모드">
              <Maximize2 size={14} />집중
            </button>
          )}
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
              <span className="hidden sm:inline">집중 해제</span>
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
            onDiscardEdit={editorHandlers.onDiscardEdit}
          />
        </div>
      </div>

      {(writingTools || data.resumedMarkdown !== undefined) && editor && <WritingTools initialTool={writingTools && writingTools !== 'all' ? writingTools : undefined}
        editor={editor} title={draft.title} activeId={activeId}
        resumedMarkdown={data.resumedMarkdown}
        setCover={cover => updateDraft({ cover })} onClose={() => { setWritingTools(null); editorHandlers.onMarkdownClosed(); }} />}

      <div className={`mx-auto grid w-full min-w-0 max-w-[1500px] grow gap-4 px-3 ${activeTool ? 'lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_320px]' : ''}`}>
        <div className="flex min-w-0 flex-col">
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
              <div className="flex items-center gap-3 text-xs">
                <div className="min-w-0 flex-1 sm:max-w-52">
                  <CategoryPicker
                    categoryTree={categoryTree}
                    value={draft.category}
                    onChange={(category) => updateDraft({ category })}
                    defaultOptionLabel={DEFAULT_CATEGORY}
                    recentStorageKey="hamlog:admin:editor-categories"
                    triggerClassName="flex h-8 w-full max-w-[260px] items-center justify-between border border-[color:var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--text-muted)] transition hover:border-[color:var(--accent)]"
                    panelClassName="absolute left-0 top-full z-40 mt-2 w-[min(320px,calc(100vw-2rem))] rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-3 shadow-lg"
                  />
                </div>
                <input aria-label="시리즈 이름" list="editor-series-names" value={draft.series}
                    className="min-h-8 min-w-0 flex-1 border-b border-[color:var(--border)] bg-transparent px-2 text-xs sm:max-w-56"
                    placeholder="시리즈 선택 또는 입력" onChange={e => updateDraft({ series: e.target.value, seriesOrder: '' })} />
                <datalist id="editor-series-names">{seriesNames.map(name => <option key={name} value={name} />)}</datalist>
              </div>
              <PostEditorHeader
                title={draft.title}
                onTitleChange={onTitleChange}
              />
              <details key={activeId || 'new'} className="editor-summary-panel">
                <summary className="flex cursor-pointer list-none items-center gap-3 py-2 text-xs text-[var(--text-muted)]">
                  <span className="shrink-0 font-semibold">{draft.summary.trim() ? '직접 쓴 요약' : '자동 요약'}</span>
                  <span className="min-w-0 flex-1 truncate">{draft.summary.trim() || suggestedSummary || '본문 첫 문단을 사용합니다.'}</span>
                  <span className="shrink-0 text-[var(--accent-strong)]">
                    <span className="summary-open">수정</span><span className="summary-close">접기</span>
                  </span>
                </summary>
                <textarea id="editor-summary" aria-label="요약 편집" rows={2} value={draft.summary}
                  className="mb-2 max-h-40 w-full resize-y rounded-md border border-[color:var(--border)] bg-transparent p-2 text-sm leading-6 [field-sizing:content]"
                  placeholder={suggestedSummary || '비워 두면 본문 첫 문단을 사용합니다.'}
                  onChange={event => updateDraft({ summary: event.target.value })} />
              </details>
            </div>
          </PostEditorCanvas>

          {!previewMode && (
            <div className="editor-tags flex min-h-[54px] w-full shrink-0 items-center bg-[var(--surface)]">
              <div className="mx-auto flex w-full max-w-[920px] flex-wrap items-center gap-2 border-t border-[color:var(--border)] py-2 sm:px-3 lg:px-6">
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
                  aria-label="글 태그"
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
            schedulePublished={uiState.schedulePublished}
            hasEdit={Boolean(editorHandlers.onDiscardEdit)}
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
