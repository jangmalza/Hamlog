import { Activity, Eye, RefreshCw, Users } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { AnalyticsSummary } from '../../../types/analytics';

interface AnalyticsSummaryPanelProps {
  summary: AnalyticsSummary | null;
  loading: boolean;
  error: string;
  days: number;
  onDays: (days: number) => void;
  onRefresh: () => void;
}

const numberFormatter = new Intl.NumberFormat('ko-KR');

const formatDate = (date: string) => {
  const parsed = new Date(`${date}T00:00:00.000Z`);
  return new Intl.DateTimeFormat('ko-KR', {
    month: 'short',
    day: 'numeric',
    weekday: 'short',
    timeZone: 'UTC'
  }).format(parsed);
};

const MetricCard = ({
  label,
  value,
  description,
  icon
}: {
  label: string;
  value: number;
  description: string;
  icon: ReactNode;
}) => (
  <div className="min-w-0 py-1 first:col-span-2 sm:first:col-span-1">
    <div className="flex items-center gap-1.5">
      <span className="text-[var(--text-muted)]" aria-hidden="true">{icon}</span>
      <p className="text-[11px] text-[var(--text-muted)]">
        {label}
      </p>
    </div>
    <p className="mt-1.5 break-words font-display text-xl font-semibold tabular-nums text-[var(--text)] sm:text-2xl">
      {numberFormatter.format(value)}
    </p>
    <p className="mt-1 text-xs text-[var(--text-muted)]">{description}</p>
  </div>
);

const AnalyticsSummaryPanel = ({
  summary,
  loading,
  error,
  days, onDays, onRefresh
}: AnalyticsSummaryPanelProps) => {
  const [custom, setCustom] = useState(false);
  const [from, setFrom] = useState('');
  const [until, setUntil] = useState('');
  const history = summary?.recentDays ?? [];
  const firstDay = history[0]?.date;
  const lastDay = history.at(-1)?.date;
  const range = custom && history.length === 90
    ? history.filter(day => (!from || day.date >= from) && (!until || day.date <= until))
    : history;
  const peak = Math.max(1, ...range.map(day => day.pageViews));
  const metrics = summary ? [
    {
      label: '현재 접속자',
      value: summary.realtimeVisitors,
      description: '최근 90초 기준',
      icon: <Activity size={15} className="text-emerald-600 dark:text-emerald-300" />
    },
    {
      label: '오늘 방문자',
      value: summary.today.visitors,
      description: '오늘 순 방문자',
      icon: <Users size={15} />
    },
    {
      label: '누적 방문자',
      value: summary.totalVisitors,
      description: '익명 순 방문자',
      icon: <Users size={15} />
    },
    {
      label: '오늘 페이지뷰',
      value: summary.today.pageViews,
      description: '오늘 열람 횟수',
      icon: <Eye size={15} />
    },
    {
      label: '누적 페이지뷰',
      value: summary.totalPageViews,
      description: '전체 열람 횟수',
      icon: <Eye size={15} />
    }
  ] : [];

  return (
    <section
      className="rounded-lg border border-[color:var(--border)] bg-[var(--surface)] p-4"
      aria-labelledby="analytics-summary-title"
      aria-busy={loading}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
            <h2 id="analytics-summary-title" className="font-display text-lg font-semibold">
              방문자 현황
            </h2>
          </div>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            원본 IP를 저장하지 않는 익명 집계 · 30초마다 자동 갱신
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[color:var(--border)] px-3 text-xs font-semibold text-[var(--text-muted)] transition hover:border-[color:var(--accent)] hover:text-[var(--accent-strong)] disabled:opacity-50"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          새로고침
        </button>
      </div>

      {error && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 dark:border-red-400/30 bg-red-50 dark:bg-red-400/10 px-3 py-2" role="alert">
          <p className="text-xs text-red-700 dark:text-red-300">{error}</p>
          <button type="button" onClick={onRefresh} className="text-xs font-semibold text-red-700 dark:text-red-300 underline">
            다시 시도
          </button>
        </div>
      )}

      {!summary && loading && (
        <p className="mt-4 text-sm text-[var(--text-muted)]" aria-live="polite">
          방문자 통계를 불러오는 중...
        </p>
      )}

      {summary && (
        <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="grid min-w-0 grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
            {metrics.map(metric => <MetricCard key={metric.label} {...metric} />)}
            {range.length > 0 && <figure className="col-span-full min-w-0 border-t border-[color:var(--border)] pt-3">
              <figcaption className="flex flex-wrap justify-between gap-2 text-xs">
                <span>일별 페이지뷰</span>
                <span className="font-semibold text-[var(--accent-strong)]">기간 합계 {numberFormatter.format(range.reduce((total, day) => total + day.pageViews, 0))}회</span>
              </figcaption>
              <div aria-hidden="true" className="mt-3 flex h-20 items-end justify-around gap-px border-b border-[color:var(--border-strong)]">
                {range.map(day => <span key={day.date} className="flex h-full min-w-0 flex-1 items-end justify-center"
                  title={formatDate(day.date) + ' · ' + day.pageViews + '회'}>
                  <span className="w-full max-w-8 rounded-t-sm bg-[var(--accent)]"
                    style={{ height: day.pageViews ? Math.max(2, day.pageViews / peak * 100) + '%' : 0 }} />
                </span>)}
              </div>
              <div className="mt-1 flex justify-between text-[11px] text-[var(--text-muted)]">
                <span>{range[0].date}</span>{range.length > 1 && <span>{range.at(-1)?.date}</span>}
              </div>
            </figure>}
          </div>

          <div className="min-w-0">
            <div className="flex items-center justify-between gap-3">
              <select aria-label="방문 통계 기간" className="bg-[var(--surface)] py-1 text-sm font-semibold" value={custom ? 'custom' : days}
                onChange={event => {
                  const manual = event.target.value === 'custom';
                  setCustom(manual);
                  setFrom('');
                  setUntil('');
                  onDays(manual ? 90 : Number(event.target.value));
                }}>
                {[7, 30, 90].map(value => <option key={value} value={value}>최근 {value}일</option>)}
                <option value="custom">기간 선택</option>
              </select>
              <span className="text-[10px] text-[var(--text-muted)]">
                {summary.timeZone}
              </span>
            </div>
            {custom && history.length === 90 && <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <input type="date" aria-label="통계 시작일" min={firstDay} max={until || lastDay} value={from || firstDay}
                onChange={e => setFrom(e.target.value)} className="min-h-9 min-w-0 flex-1 rounded border border-[color:var(--border)] bg-transparent px-1" />
              <span>~</span>
              <input type="date" aria-label="통계 종료일" min={from || firstDay} max={lastDay} value={until || lastDay}
                onChange={e => setUntil(e.target.value)} className="min-h-9 min-w-0 flex-1 rounded border border-[color:var(--border)] bg-transparent px-1" />
              {!range.length && <p className="w-full text-[var(--danger)]">최근 90일 안에서 시작일과 종료일을 확인해 주세요.</p>}
            </div>}
            <div key={range.length} className="mt-3 max-h-72 overflow-auto">
              {summary.recentDays.length !== days && <p className="py-2 text-xs">{loading ? '통계 갱신 중…' : '선택한 기간을 불러오지 못해 이전 통계를 표시합니다.'}</p>}
              <table className="w-full min-w-[280px] text-xs">
                <thead className="text-[var(--text-muted)]">
                  <tr>
                    <th scope="col" className="pb-2 text-left font-medium">날짜</th>
                    <th scope="col" className="pb-2 text-right font-medium">방문자</th>
                    <th scope="col" className="pb-2 text-right font-medium">페이지뷰</th>
                  </tr>
                </thead>
                <tbody>
                  {[...range].reverse().map(day => (
                    <tr key={day.date} className="border-t border-[color:var(--border)]">
                      <th scope="row" className="py-1.5 text-left font-medium text-[var(--text)]">
                        {formatDate(day.date)}
                      </th>
                      <td className="py-1.5 text-right text-[var(--text-muted)]">
                        {numberFormatter.format(day.visitors)}
                      </td>
                      <td className="py-1.5 text-right text-[var(--text-muted)]">
                        {numberFormatter.format(day.pageViews)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

export default AnalyticsSummaryPanel;
