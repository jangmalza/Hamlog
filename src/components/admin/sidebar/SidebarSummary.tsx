import type { SidebarSummaryProps } from './types';

export default function SidebarSummary({
  totalCount,
  saving,
  onNew,
  statusCount
}: SidebarSummaryProps) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[color:var(--border)] pb-4">
      <div className="space-y-2">
        <div>
          <p className="text-[10px] font-semibold text-[var(--text-muted)]">
            글 관리
          </p>
          <h2 className="mt-1 font-display text-lg font-semibold text-[var(--text)]">
            {totalCount}개 글
          </h2>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] tabular-nums text-[var(--text-muted)]">
          <span>
            초안 {statusCount.draft}
          </span>
          <span>
            예약 {statusCount.scheduled}
          </span>
          <span>
            발행 {statusCount.published}
          </span>
        </div>
      </div>
      <button
        type="button"
        onClick={onNew}
        disabled={saving}
        className="angular-control rounded-lg bg-[var(--accent)] dark:bg-[var(--text)] px-4 py-2 text-xs font-semibold text-[var(--on-accent)] dark:text-[var(--bg)] transition hover:opacity-90 disabled:opacity-50"
      >
        새 글
      </button>
    </div>
  );
}
