import { EditorContent } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import type { ReactNode } from 'react';
import type { PostDraft } from '../../../types/admin';
import DevicePreview from './DevicePreview';
import PostArticleHeader from '../../PostArticleHeader';
import PostContent from '../../PostContent';
import { EditorActionContext } from '../../../contexts/EditorActionContext';
import { ColumnBubbleMenu } from '../../editor/extensions/ColumnBubbleMenu';
import { TableBubbleMenu } from '../../editor/extensions/TableBubbleMenu';

interface PostEditorCanvasProps {
  editor: Editor | null;
  previewMode: boolean;
  draft: Pick<PostDraft, 'title' | 'summary' | 'tags' | 'contentHtml'>;
  currentCoverUrl?: string;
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
  uploadError,
  fileInputRef,
  onImageUpload,
  onSetCoverFromContent,
  uploadLocalImage,
  children
}: PostEditorCanvasProps) {
  return (
    <>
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
        <DevicePreview>
          <article data-testid="post-editor-preview" className="public-site mx-auto min-h-[560px] w-full max-w-[880px] space-y-8 bg-[var(--bg)] px-4 py-6 lg:px-6">
            <PostArticleHeader
              post={{
                title: draft.title.trim() || '제목 없음',
                summary: draft.summary.trim(),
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
        </DevicePreview>
      )}

      <div
        className={`grow flex-col bg-[var(--surface)] ${previewMode ? 'hidden' : 'flex'}`}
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
            className="mx-auto flex w-full max-w-[920px] grow flex-col border-none px-0 shadow-none outline-none ring-0 sm:px-3 lg:px-6 [&_.ProseMirror]:grow [&_.ProseMirror]:bg-[var(--surface)] [&_.ProseMirror]:px-0 [&_.ProseMirror]:py-5 [&_.ProseMirror]:shadow-none"
          />
          <TableBubbleMenu editor={editor} enabled={!previewMode} />
          <ColumnBubbleMenu editor={editor} enabled={!previewMode} />
        </EditorActionContext.Provider>
      </div>
    </>
  );
}
