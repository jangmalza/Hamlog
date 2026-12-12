import React, { useEffect, useId, useRef, useState } from 'react';
import { EllipsisVertical, History, ImageMinus, ListTree, Maximize2, Plus, Trash2 } from 'lucide-react';
import { POST_TOOL_LABELS, POST_TOOLS, type PostTool } from './postTools';

interface PostEditorMenuProps {
  activeId: string | null;
  saving: boolean;
  previewMode: boolean;
  focusMode: boolean;
  activeTool: PostTool | null;
  revisionCount: number;
  onSelectTool: (tool: PostTool) => void;
  onToggleFocus?: () => void;
  onNewPost?: () => void;
  onDelete: () => void;
  onDiscardEdit?: () => void;
}

const itemBaseClass = 'flex min-h-11 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-xs transition-colors disabled:cursor-not-allowed disabled:opacity-50 md:min-h-9';
const itemClass = `${itemBaseClass} text-[var(--text)] hover:bg-[var(--surface-muted)] disabled:hover:bg-transparent`;
const dangerItemClass = `${itemBaseClass} text-red-500 hover:bg-red-50 disabled:hover:bg-transparent dark:text-red-300 dark:hover:bg-red-400/10`;

const toolIcons: Record<PostTool, React.ReactNode> = {
  toc: <ListTree size={15} aria-hidden="true" />,
  revisions: <History size={15} aria-hidden="true" />,
  cleanup: <ImageMinus size={15} aria-hidden="true" />
};

/**
 * Everything that is not writing, saving or publishing: the occasional tools
 * (outline, revisions, image cleanup) and the actions on the post itself.
 */
const PostEditorMenu: React.FC<PostEditorMenuProps> = ({
  activeId,
  saving,
  previewMode,
  focusMode,
  activeTool,
  revisionCount,
  onSelectTool,
  onToggleFocus,
  onNewPost,
  onDiscardEdit,
  onDelete
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [open]);

  const run = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <div
      ref={rootRef}
      className="relative shrink-0"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={event => {
        if (event.key !== 'Escape' || !open) return;
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(current => !current)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={open ? '글 메뉴 닫기' : '글 메뉴 열기'}
        title="글 메뉴"
        className={`inline-flex h-11 w-11 items-center justify-center rounded-md text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] md:h-8 md:w-8 ${open ? 'bg-[var(--surface-muted)]' : ''}`}
      >
        <EllipsisVertical size={16} />
      </button>

      {open && (
        <div
          id={menuId}
          role="group"
          aria-label="글 메뉴"
          className="absolute right-0 top-full z-40 mt-1 max-h-[65dvh] w-52 overflow-y-auto rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-1 shadow-lg"
        >
          {POST_TOOLS.map(tool => (
            <button
              key={tool}
              type="button"
              onClick={() => run(() => onSelectTool(tool))}
              disabled={previewMode}
              aria-pressed={activeTool === tool}
              title={previewMode ? '미리보기 중에는 열 수 없습니다' : undefined}
              className={`${itemClass} ${activeTool === tool ? 'bg-[var(--surface-muted)]' : ''}`}
            >
              {toolIcons[tool]}
              <span className="flex-1">{POST_TOOL_LABELS[tool]}</span>
              {tool === 'revisions' && activeId && (
                <span className="tabular-nums text-[var(--text-muted)]" aria-hidden="true">{revisionCount}</span>
              )}
            </button>
          ))}

          <div className="my-1 border-t border-[color:var(--border)]" />

          {onToggleFocus && !focusMode && (
            <button
              type="button"
              onClick={() => run(onToggleFocus)}
              aria-label="집중 모드 켜기"
              className={itemClass}
            >
              <Maximize2 size={15} aria-hidden="true" />
              집중 모드
            </button>
          )}
          {onNewPost && (
            <button
              type="button"
              onClick={() => run(onNewPost)}
              disabled={saving || !activeId}
              aria-label="새 글 작성"
              title={activeId ? undefined : '새 글을 작성 중입니다'}
              className={itemClass}
            >
              <Plus size={15} aria-hidden="true" />
              새 글
            </button>
          )}
          {onDiscardEdit && (
            <button type="button" onClick={() => run(onDiscardEdit)} disabled={saving} className={dangerItemClass}>
              수정 초안 폐기
            </button>
          )}
          {activeId && (
            <button
              type="button"
              onClick={() => run(onDelete)}
              disabled={saving}
              aria-label="글 삭제"
              title="휴지통으로 이동"
              className={dangerItemClass}
            >
              <Trash2 size={15} aria-hidden="true" />
              삭제
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default PostEditorMenu;
