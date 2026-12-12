import LoadingSpinner from '../../LoadingSpinner';
import SidebarPostListItem from './SidebarPostListItem';
import type { SidebarPostListProps } from './types';

export default function SidebarPostList({
  options,
  loading,
  error,
  onReload,
  posts,
  activeId,
  onSelect
}: SidebarPostListProps) {
  if (loading && !posts.length) {
    return (
      <div className="flex justify-center py-8">
        <LoadingSpinner />
      </div>
    );
  }

  if (error && !posts.length) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-400/10 p-4 text-center text-sm text-red-600 dark:text-red-300">
        {error}
        <button
          type="button"
          onClick={onReload}
          className="mt-2 block w-full rounded-lg bg-[var(--surface)] py-2 text-xs font-bold transition-transform hover:scale-[1.02]"
        >
          다시 시도
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-0.5">
      {error && <p role="alert" className="break-words text-xs text-[var(--danger)]">{error}</p>}
      {posts.map(post => <SidebarPostListItem key={post.id} post={post} selected={activeId === post.id}
        now={options.now} onSelect={onSelect} />)}

      {posts.length === 0 && (
        <div className="px-4 py-10 text-center text-sm text-[var(--text-muted)]">
          표시할 글이 없습니다.
        </div>
      )}
    </div>
  );
}
