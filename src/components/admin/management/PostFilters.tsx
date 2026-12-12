import { useState } from 'react';
import { ArrowDownWideNarrow, RefreshCw, Search, SlidersHorizontal, X } from 'lucide-react';
import { postSortOptions, reviewLabels } from '../../../utils/adminPosts';
import type { ManagementPage } from '../../../api/managementApi';
import type { Query } from './useManagementList';

const tabs = [
  ['all', '전체'], ['published', '발행'], ['draft', '초안'], ['scheduled', '예약'], ['editing', '수정 초안']
] as const;
export default function PostFilters({ data, filters, update, refresh, loading }: {
  data?: ManagementPage; filters: Query; update: (changes: Query, reset?: boolean) => void; refresh: () => void; loading: boolean;
}) {
  const [open, setOpen] = useState(false);
  const current = filters.status || 'all';
  const badges: [keyof Query, string | undefined][] = [
    ['category', filters.category], ['tag', filters.tag && '#' + filters.tag], ['series', filters.series],
    ['review', filters.review === 'seo' ? 'SEO 미설정' : reviewLabels[filters.review as keyof typeof reviewLabels]],
    ['featured', filters.featured && '인기글'], ['from', filters.from && filters.from + '부터'], ['to', filters.to && filters.to + '까지']
  ];
  const active = badges.filter(([, label]) => label);
  const choose = (key: 'category' | 'series' | 'tag', label: string, values: string[] = []) => (
    <select aria-label={label} className="pm-field" value={filters[key] || ''}
      onChange={e => update({ [key]: e.target.value, ...(key === 'category' && !e.target.value ? { descendants: '' } : {}) })}>
      <option value="">전체 {label}</option>
      {[...new Set([...values, filters[key]])].map(value => value && <option key={value}>{value}</option>)}
    </select>
  );
  return <>
    <nav aria-label="글 상태" className="pm-tabs">
      {tabs.map(([key, label]) => <button key={key} aria-pressed={current === key} onClick={() => update({
        status: key === 'all' ? '' : key,
        sort: key === 'scheduled' ? 'scheduled' : filters.sort === 'scheduled' ? '' : filters.sort
      })}>{label}<span>{data?.counts[key] ?? '–'}</span></button>)}
    </nav>
    <div className="pm-filters">
      <div className="pm-search">
        <Search size={17} aria-hidden="true" />
        <input type="search" value={filters.q ?? ''} aria-label="글 검색" maxLength={120}
          placeholder="제목, 본문, 태그, 시리즈 검색" onChange={e => update({ q: e.target.value })} />
        {filters.q && <button className="pm-icon" aria-label="검색 지우기" onClick={() => update({ q: '' })}><X size={16} /></button>}
      </div>
      <div className="hidden lg:ml-auto lg:block">{choose('category', '카테고리', data?.categories)}</div>
      <div className="relative">
        <ArrowDownWideNarrow className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={16} />
        <select aria-label="글 정렬" className="pm-field !pl-9" value={filters.sort || 'updated'} onChange={e => update({ sort: e.target.value })}>
          {Object.entries(postSortOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </div>
      <button className="pm-button" aria-expanded={open} aria-controls="list-details" onClick={() => setOpen(!open)}>
        <SlidersHorizontal size={15} />필터{active.length > 0 && ` ${active.length}`}
      </button>
      <button className="pm-icon" title="새로고침" aria-label="새로고침" disabled={loading} onClick={refresh}><RefreshCw size={16} /></button>
    </div>
    {open && <div id="list-details" className="pm-details">
      <div className="lg:hidden">{choose('category', '카테고리', data?.categories)}</div>
      {choose('series', '시리즈', data?.series)}
      {choose('tag', '태그', data?.tags)}
      <select aria-label="점검 항목" className="pm-field" value={filters.review || ''} onChange={e => update({ review: e.target.value })}>
        <option value="">전체 점검 항목</option>
        {Object.entries(reviewLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
        <option value="seo">SEO 제목·설명 미설정</option>
      </select>
      <select aria-label="날짜 기준" className="pm-field" value={filters.date || 'updated'} onChange={e => update({ date: e.target.value })}>
        <option value="updated">수정일</option><option value="created">작성일</option><option value="published">발행일</option>
      </select>
      <input aria-label="시작일" type="date" className="pm-field" value={filters.from ?? ''} max={filters.to} onChange={e => update({ from: e.target.value })} />
      <input aria-label="종료일" type="date" className="pm-field" value={filters.to ?? ''} min={filters.from} onChange={e => update({ to: e.target.value })} />
      <label><input type="checkbox" checked={filters.featured === '1'} onChange={e => update({ featured: e.target.checked ? '1' : '' })} />인기글만</label>
      {filters.category && <label><input type="checkbox" checked={filters.descendants === '1'} onChange={e => update({ descendants: e.target.checked ? '1' : '' })} />하위 분류 포함</label>}
    </div>}
    {(active.length > 0 || filters.q || filters.status) && <div className="mb-4 flex flex-wrap items-center gap-2 text-xs">
      {active.map(([key, label]) => <button className="pm-chip" key={key} onClick={() => update({ [key]: '', ...(key === 'category' ? { descendants: '' } : {}) })}>
        <span className="truncate">{label}</span><X size={13} aria-label="해제" /></button>)}
      <button className="min-h-8 px-1 underline underline-offset-4" onClick={() => update({ size: filters.size }, true)}>필터 초기화</button>
    </div>}
  </>;
}
