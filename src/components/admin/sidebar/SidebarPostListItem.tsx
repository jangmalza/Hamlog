import { adminStatus } from '../../../utils/adminPosts';
import type { Post } from '../../../data/blogData';
import { formatScheduleLabel } from '../../../utils/adminDate';
import { formatDate } from '../../../utils/formatDate';
import { getPostStatusLabel, normalizePostStatus } from '../../../utils/postStatus';

interface SidebarPostListItemProps {
  post: Post;
  now: number;
  selected: boolean;
  onSelect: (post: Post) => void;
}

export default function SidebarPostListItem({
  post,
  selected,
  now,
  onSelect
}: SidebarPostListItemProps) {
  const item = post.editDraft ?? post;
  const normalizedStatus = normalizePostStatus(post.status);
  const statusMeta = getPostStatusLabel(adminStatus(post, now));

  return (
    <button
      type="button"
      onClick={() => onSelect(post)}
      className={`group relative flex min-w-0 flex-1 flex-col gap-1.5 rounded-md px-2.5 py-2.5 text-left transition-colors ${
        selected ? 'bg-[var(--surface-muted)]' : 'hover:bg-[var(--surface-muted)]'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1.5">
          <h3
            className="font-display break-words [overflow-wrap:anywhere] text-sm font-semibold leading-snug text-[var(--text)]"
          >
            {post.editDraft && <span className="mr-1 text-xs text-[var(--accent-strong)]">수정 초안</span>}
            {item.title || '제목 없음'}
          </h3>
          {post.editDraft && <p className="text-xs text-[var(--text-muted)]">기존 제목 · {post.title}</p>}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
            {item.featured && (
              <span className="text-[10px] font-semibold text-[var(--accent-strong)]">
                인기
              </span>
            )}
            <span>{item.category || '미분류'}</span>
            <span>조회 {(post.views ?? 0).toLocaleString()}회</span>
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
          {normalizedStatus === 'scheduled' ? (adminStatus(post, now) === 'published' ? '예약 발행 완료' : '예약 대기') : statusMeta.label}
        </span>
      </div>

      {item.series && (
        <div className="truncate text-[11px] text-[var(--text-muted)]">
          {item.series}{item.seriesOrder ? ' · ' + item.seriesOrder + '편' : ''}
        </div>
      )}
    </button>
  );
}
