import type { Post } from '../../../data/blogData';
import { formatScheduleLabel } from '../../../utils/adminDate';
import { formatDate } from '../../../utils/formatDate';
import { getPostStatusLabel, normalizePostStatus } from '../../../utils/postStatus';

interface SidebarPostListItemProps {
  post: Post;
  selected: boolean;
  onSelect: (post: Post) => void;
}

export default function SidebarPostListItem({
  post,
  selected,
  onSelect
}: SidebarPostListItemProps) {
  const normalizedStatus = normalizePostStatus(post.status);
  const statusMeta = getPostStatusLabel(normalizedStatus);

  return (
    <button
      type="button"
      onClick={() => onSelect(post)}
      className={`group relative flex flex-col gap-1.5 rounded-md px-2.5 py-2.5 text-left transition-colors ${
        selected ? 'bg-[var(--surface-muted)]' : 'hover:bg-[var(--surface-muted)]'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h3
            className="font-display text-sm font-semibold leading-snug text-[var(--text)]"
          >
            {post.title || '제목 없음'}
          </h3>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
            {post.featured && (
              <span className="text-[10px] font-semibold text-[var(--accent-strong)]">
                인기
              </span>
            )}
            <span>{post.category || '미분류'}</span>
            <span>•</span>
            <span>
              {normalizedStatus === 'scheduled' && post.scheduledAt
                ? formatScheduleLabel(post.scheduledAt)
                : formatDate(post.publishedAt)}
            </span>
          </div>
        </div>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${statusMeta.className}`}
        >
          {statusMeta.label}
        </span>
      </div>

      {post.series && (
        <div className="truncate text-[11px] text-[var(--text-muted)]">
          {post.series}
        </div>
      )}
    </button>
  );
}
