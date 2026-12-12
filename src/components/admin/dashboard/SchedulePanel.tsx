import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Post } from '../../../types/blog';
import { formatSiteDate, getSiteTimeZone } from '../../../utils/siteTime';

interface Props {
  queue: Post[];
  onSelect: (post: Post) => void;
  onOpen: () => void;
}

const link = 'min-h-9 rounded px-2 text-xs font-semibold text-[var(--accent-strong)] hover:bg-[var(--accent-soft)]';

export default function SchedulePanel({ queue, onSelect, onOpen }: Props) {
  const [calendar, setCalendar] = useState(false);
  const [month, setMonth] = useState(() => formatSiteDate().slice(0, 7));
  const [day, setDay] = useState('');
  const dates = useMemo(() => queue.map(post => ({
    post, date: formatSiteDate(Date.parse(post.scheduledAt!))
  })), [queue]);
  const first = new Date(month + '-01T00:00:00Z');
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const move = (change: number) => {
    first.setUTCMonth(first.getUTCMonth() + change);
    setMonth(first.toISOString().slice(0, 7));
    setDay('');
  };
  const shown = calendar ? dates.filter(item => item.date.startsWith(day || month)) : dates;
  const formatter = new Intl.DateTimeFormat('ko-KR', {
    timeZone: getSiteTimeZone(), month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });

  return <section className="min-w-0">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-display text-lg font-semibold">예약 대기 <span className="text-[var(--accent-strong)]">{queue.length}건</span></h2>
      <div>
        <button className={link} aria-pressed={calendar} onClick={() => {
          if (!calendar) setMonth((dates[0]?.date ?? formatSiteDate()).slice(0, 7));
          setDay('');
          setCalendar(!calendar);
        }}>{calendar ? '목록 보기' : '달력 보기'}</button>
        <button className={link} onClick={onOpen}>예약 글 전체</button>
      </div>
    </div>
    <p className="mb-2 text-xs text-[var(--text-muted)]">{getSiteTimeZone()} 기준</p>
    {calendar && <div className="mb-3 rounded-lg bg-[var(--surface)] p-3">
      <div className="flex items-center justify-between">
        <button className={link} aria-label="이전 달" onClick={() => move(-1)}><ChevronLeft size={18} /></button>
        <button className={link} onClick={() => setDay('')} aria-label="선택한 달 전체 보기">{month.replace('-', '년 ')}월</button>
        <button className={link} aria-label="다음 달" onClick={() => move(1)}><ChevronRight size={18} /></button>
      </div>
      <div className="grid grid-cols-7 text-center text-xs">
        {Array.from('일월화수목금토').map(name => <span className="py-2 text-[var(--text-muted)]" key={name}>{name}</span>)}
        {Array.from({ length: days }, (_, index) => {
          const key = month + '-' + String(index + 1).padStart(2, '0');
          const count = dates.filter(item => item.date === key).length;
          return <button key={key} style={index ? undefined : { gridColumnStart: first.getUTCDay() + 1 }}
            disabled={!count} aria-pressed={key === day} aria-label={key + ' 예약 ' + count + '건'}
            className={`relative min-h-10 rounded-md disabled:text-[var(--text-muted)] ${day === key
              ? 'bg-[var(--accent)] text-[var(--on-accent)]' : count ? 'bg-[var(--accent-soft)] font-bold text-[var(--accent-strong)]' : ''}`}
            onClick={() => setDay(day === key ? '' : key)}>{index + 1}
            {count > 0 && <span className="absolute inset-x-0 bottom-1 mx-auto size-1 rounded-full bg-current" />}
          </button>;
        })}
      </div>
    </div>}
    <ul className="max-h-64 overflow-auto">
      {shown.map(({ post }) => <li key={post.id}>
        <button onClick={() => onSelect(post)} className="flex min-h-11 w-full items-center gap-4 border-t border-[color:var(--border)] py-2 text-left text-sm hover:text-[var(--accent-strong)]">
          <time className="shrink-0 text-xs font-semibold tabular-nums text-[var(--accent-strong)]" dateTime={post.scheduledAt}>
            {formatter.format(Date.parse(post.scheduledAt!))}
          </time>
          <span className="truncate">{post.title}</span>
        </button>
      </li>)}
    </ul>
    {!shown.length && <p className="border-t border-[color:var(--border)] py-5 text-sm text-[var(--text-muted)]">
      {calendar ? '선택한 기간에 예약된 글이 없습니다.' : '예약된 글이 없습니다.'}
    </p>}
  </section>;
}
