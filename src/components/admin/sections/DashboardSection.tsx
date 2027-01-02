import { useEffect, useState } from 'react';
import { ArrowUpRight, PenLine } from 'lucide-react';
import type { Post, PostStatus } from '../../../types/blog';
import type { DashboardStats } from '../../../types/admin';
import type { ModeratedComment } from '../../../types/comment';
import { fetchModerationComments } from '../../../api/commentModerationApi';
import { adminStatus, needsReview, reviewLabels, sortPosts, type PostSort, type ReviewFilter } from '../../../utils/adminPosts';
import { getPostStatusLabel } from '../../../utils/postStatus';
import { formatDate } from '../../../utils/formatDate';
import AnalyticsSummaryPanel from '../dashboard/AnalyticsSummaryPanel';
import type { useAnalyticsSummary } from '../../../hooks/useAnalyticsSummary';
import SchedulePanel from '../dashboard/SchedulePanel';

export interface DashboardFilter {
  status?: PostStatus;
  sort?: PostSort;
  category?: string;
  review?: ReviewFilter;
}

interface DashboardSectionProps {
  stats: DashboardStats;
  posts: Post[];
  now: number;
  onSelectPost: (post: Post) => void;
  onList: (filter: DashboardFilter) => void;
  onNew: () => void;
  onComments: (commentId?: string) => void;
  analytics: ReturnType<typeof useAnalyticsSummary>;
}

const row = 'flex min-h-11 w-full items-center justify-between gap-3 border-t border-[color:var(--border)] py-2 text-left text-sm hover:text-[var(--accent-strong)]';
const heading = 'mb-2 flex min-h-9 flex-wrap items-center justify-between gap-2 text-lg font-semibold';
const more = 'min-h-9 text-xs font-semibold text-[var(--accent-strong)] hover:underline';
const grid = 'grid gap-x-12 gap-y-7 md:grid-cols-2';

function LatestComments({ open }: { open: DashboardSectionProps['onComments'] }) {
  const [comments, setComments] = useState<ModeratedComment[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetchModerationComments({ page: 1, pageSize: 3, visibility: 'all' }, controller.signal)
      .then(result => setComments(result.comments))
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, []);
  return <section className="min-w-0">
    <div className={heading}><h2>최근 댓글</h2><button className={more} onClick={() => open()}>댓글 전체</button></div>
    {comments?.map(comment => <button key={comment.id} className={row} onClick={() => open(comment.id)}>
      <span className="shrink-0 truncate max-w-[30%] font-semibold">{comment.author}</span>
      <span className="min-w-0 flex-1 truncate">{comment.content}</span>
      {comment.moderation.hidden && <span className="text-xs">숨김</span>}
    </button>)}
    {!comments?.length && <p className="text-sm text-[var(--text-muted)]">
      {failed ? '최근 댓글을 불러오지 못했습니다.' : comments ? '아직 댓글이 없습니다.' : '댓글을 불러오는 중입니다.'}
    </p>}
  </section>;
}

export default function DashboardSection({ stats, posts, now, onSelectPost, onList, onNew, onComments, analytics }: DashboardSectionProps) {
  const [tab, setTab] = useState<'updated' | 'published' | 'views'>('updated');
  const recent = tab === 'published' ? stats.recentPublished : sortPosts(posts, tab, now).slice(0, 5);
  const counters: [string, number, DashboardFilter][] = [
    ['전체 글', posts.length, {}], ['현재 공개', stats.visibleCount, { status: 'published' }],
    ['예약 대기', stats.upcomingScheduled.length, { status: 'scheduled', sort: 'scheduled' }],
    ['초안', stats.statusCount.draft, { status: 'draft', sort: 'updated' }]
  ];
  return <div className="mx-auto grid max-w-7xl gap-y-8 px-2 pb-10 sm:px-5">
    <section>
      <div className="mb-5 flex items-center justify-between">
        <h1 className="font-display text-2xl font-bold">대시보드</h1>
        <button className="flex min-h-11 items-center gap-2 rounded-lg bg-[var(--accent)] px-5 text-sm font-semibold text-[var(--on-accent)] hover:opacity-90" onClick={onNew}>
          <PenLine size={16} />새 글 작성
        </button>
      </div>
      <div className="grid grid-cols-2 gap-x-6 border-y border-[color:var(--border-strong)] py-2 sm:grid-cols-4">
        {counters.map(([label, count, filter]) => <button key={label} onClick={() => onList(filter)}
          className="group flex items-center gap-3 py-3 text-left hover:text-[var(--accent-strong)]">
          <span className="text-sm">{label}</span>
          <strong className="text-xl tabular-nums">{count}</strong>
          <ArrowUpRight size={15} className="text-[var(--accent)] transition-transform group-hover:translate-x-0.5" />
        </button>)}
      </div>
    </section>
    <div className={grid}>
      <section className="min-w-0">
        <div className={heading}>
          <div className="flex gap-4">
            {(['updated', 'published', 'views'] as const).map((key, index) =>
              <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}
                className={tab === key ? 'min-h-9 border-b-2 border-[color:var(--accent)] text-sm text-[var(--accent-strong)]' : 'min-h-9 text-sm text-[var(--text-muted)]'}>
                {['최근 수정', '최근 발행', '인기 글'][index]}
              </button>)}
          </div>
          <button className={more} onClick={() => onList({ sort: tab, status: tab === 'published' ? 'published' : undefined })}>전체 보기</button>
        </div>
        {recent.map(post => <button key={post.id} onClick={() => onSelectPost(post)} className={row}>
          <span className="w-10 shrink-0 text-xs text-[var(--accent-strong)]">{getPostStatusLabel(adminStatus(post, now)).label}</span>
          <span className="min-w-0 flex-1 truncate font-semibold">{post.title}</span>
          <span className="text-xs text-[var(--text-muted)]">{tab === 'views' ? (post.views ?? 0).toLocaleString() + '회' : formatDate(tab === 'updated' ? post.updatedAt || post.publishedAt : post.publishedAt)}</span>
        </button>)}
        {!recent.length && <p className="py-4 text-sm text-[var(--text-muted)]">표시할 글이 없습니다.</p>}
      </section>
      <SchedulePanel queue={stats.upcomingScheduled} onSelect={onSelectPost} onOpen={() => onList({ status: 'scheduled', sort: 'scheduled' })} />
    </div>
    <div className={grid}>
      <LatestComments open={onComments} />
      <section>
        <h2 className={heading}>글 점검</h2>
        {(Object.keys(reviewLabels) as ReviewFilter[]).map(key =>
          <button key={key} className={row} onClick={() => onList({ review: key })}>
            {reviewLabels[key]}<span className="font-semibold text-[var(--accent-strong)]">{posts.filter(post => needsReview(post, key)).length}편</span>
          </button>)}
      </section>
    </div>
    <AnalyticsSummaryPanel summary={analytics.summary} loading={analytics.loading} error={analytics.error}
      days={analytics.days} onDays={analytics.setDays} onRefresh={() => void analytics.refresh()} />
    <section>
      <h2 className={heading}>카테고리 분포 <span className="text-xs font-normal text-[var(--text-muted)]">
        카테고리 {stats.categoriesCount}개 · 태그 {stats.tagsCount}개 · 시리즈 {stats.seriesCount}개
      </span></h2>
      {stats.topCategories.map(category => <button key={category.name} className={row} onClick={() => onList({ category: category.name })}>
        <span className="w-1/3 truncate">{category.name}</span>
        <span className="h-1.5 flex-1 rounded-full bg-[var(--surface-muted)]">
          <span className="block h-full rounded-full bg-[var(--accent)]" style={{ width: category.count / posts.length * 100 + '%' }} />
        </span>
        <span className="w-12 text-right">{category.count}편</span>
      </button>)}
    </section>
  </div>;
}
