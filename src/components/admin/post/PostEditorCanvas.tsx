import { EditorContent } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { PostDraft } from '../../../types/admin';
import PostArticleHeader from '../../PostArticleHeader';
import PostContent from '../../PostContent';
import { EditorActionContext } from '../../../contexts/EditorActionContext';
import { ColumnBubbleMenu } from '../../editor/extensions/ColumnBubbleMenu';
import { TableBubbleMenu } from '../../editor/extensions/TableBubbleMenu';
import { EditorToolbar } from '../../editor/EditorToolbar';

interface PostEditorCanvasProps {
  editor: Editor | null;
  previewMode: boolean;
  draft: Pick<PostDraft, 'title' | 'summary' | 'tags' | 'contentHtml'>;
  currentCoverUrl?: string;
  onLink: () => void;
  onToolbarUpload: () => void;
  onInsertImageUrl: () => void;
  uploadingImage: boolean;
  uploadError: string | null;
  fileInputRef: React.RefObject<HTMLInputElement>;
  onImageUpload: (file: File) => void;
  onSetCoverFromContent?: (src?: string) => void;
  uploadLocalImage?: (file: File) => Promise<{ url: string }>;
  children?: ReactNode;
}

export default function PostEditorCanvas({
  editor,
  previewMode,
  draft,
  currentCoverUrl,
  onLink,
  onToolbarUpload,
  onInsertImageUrl,
  uploadingImage,
  uploadError,
  fileInputRef,
  onImageUpload,
  onSetCoverFromContent,
  uploadLocalImage,
  children
}: PostEditorCanvasProps) {
  const toolbarStateClass = previewMode ? 'pointer-events-none opacity-60' : '';
  const toolbarRegionRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (toolbarRegionRef.current) {
      toolbarRegionRef.current.inert = previewMode;
    }
  }, [previewMode]);

  return (
    <>
      <div
        ref={toolbarRegionRef}
        className={`relative z-20 sm:sticky sm:top-[calc(var(--admin-header-offset)+var(--admin-post-command-offset))] ${toolbarStateClass}`}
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

      {uploadError && (
        <p role="alert" className="text-xs text-red-500 dark:text-red-300">{uploadError}</p>
      )}

      <input
        ref={fileInputRef}
        data-testid="editor-image-input"
        type="file"
        accept="image/*"
        className="hidden"
        onChange={event => {
          const file = event.target.files?.[0];
          if (file) {
            onImageUpload(file);
          }
          event.target.value = '';
        }}
      />

      {previewMode && (
        <article data-testid="post-editor-preview" className="public-site mx-auto min-h-[560px] w-full max-w-[920px] space-y-8 bg-[var(--surface)] px-0 py-6 sm:px-3 lg:px-6">
          <PostArticleHeader
            post={{
              title: draft.title.trim() || '제목 없음',
              summary: draft.summary.trim() || '요약이 없습니다.',
              tags: draft.tags
            }}
            readOnly
          />
          {draft.contentHtml.trim() ? (
            <PostContent contentHtml={draft.contentHtml} />
          ) : (
            <p className="text-sm text-[var(--text-muted)]">
              미리볼 내용이 없습니다. 본문을 입력해 주세요.
            </p>
          )}
        </article>
      )}

      <div
        className={`min-h-[560px] bg-[var(--surface)] ${previewMode ? 'hidden' : ''}`}
        aria-hidden={previewMode}
      >
        {children}
        <EditorActionContext.Provider
          value={{
            onSetCover: src => onSetCoverFromContent?.(src),
            currentCoverUrl,
            uploadLocalImage
          }}
        >
          <EditorContent
            editor={editor}
            className="mx-auto w-full max-w-[920px] border-none px-0 shadow-none outline-none ring-0 sm:px-3 lg:px-6 [&_.ProseMirror]:min-h-[420px] [&_.ProseMirror]:bg-[var(--surface)] [&_.ProseMirror]:px-0 [&_.ProseMirror]:py-5 [&_.ProseMirror]:shadow-none"
          />
          <TableBubbleMenu editor={editor} enabled={!previewMode} />
          <ColumnBubbleMenu editor={editor} enabled={!previewMode} />
        </EditorActionContext.Provider>
      </div>
    </>
  );
}
