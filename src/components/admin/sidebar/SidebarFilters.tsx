import { useState } from 'react';
import { normalizeCategoryKey } from '../../../utils/category';
import CategoryPicker from '../category/CategoryPicker';
import type { SidebarFiltersProps } from './types';

const SEARCH_QUERY_MAX_LENGTH = 120;

export default function SidebarFilters({
  options,
  searchQuery,
  onSearchChange,
  filterStatus,
  onFilterStatusChange,
  filterCategory,
  onFilterCategoryChange,
  filterCategoryIncludeDescendants,
  onFilterCategoryIncludeDescendantsChange,
  categoryTree,
  statusFilters,
  quickCategoryNodes
}: SidebarFiltersProps) {
  const [expanded, setExpanded] = useState(false);
  const active = [
    filterStatus === 'all' ? '' : statusFilters.find(item => item.key === filterStatus)?.label,
    filterCategory === 'all' ? '' : filterCategory
  ].filter(Boolean).join(' · ');
  const hasFilters = Boolean(active || options.series || options.review || searchQuery);

  return (
    <div className="space-y-3">
      <div className="relative">
        <input
          type="search"
          placeholder="제목, 본문, 태그, 시리즈 검색"
          aria-label="글 검색"
          value={searchQuery}
          onChange={event => onSearchChange(event.target.value)}
          maxLength={SEARCH_QUERY_MAX_LENGTH}
          className="w-full rounded-lg border border-[color:var(--border)] bg-[var(--surface-muted)] px-4 py-2.5 text-sm outline-none transition focus:border-[var(--accent)]"
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(value => !value)}
          className="py-2 text-[11px] font-semibold text-[var(--text-muted)] transition-colors hover:text-[var(--text)]"
        >
          {expanded ? '필터 숨기기' : '필터 열기'}{!expanded && active && <span className="ml-2 text-[var(--accent-strong)]">{active}</span>}
        </button>
        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              onFilterStatusChange('all');
              onFilterCategoryChange('all');
              onFilterCategoryIncludeDescendantsChange(true);
              onSearchChange('');
              options.setReview('');
              options.setSeries('');
              options.setSort('published');
            }}
            className="text-[11px] font-medium text-[var(--text-muted)] transition hover:text-[var(--text)]"
          >
            필터 초기화
          </button>
        )}
      </div>

      {expanded && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-1">
            {statusFilters.map(option => (
              <button
                key={option.key}
                type="button"
                aria-pressed={filterStatus === option.key}
                onClick={() => {
                  onFilterStatusChange(option.key);
                  if (option.key === 'scheduled') options.setSort('scheduled');
                  else if (options.sort === 'scheduled') options.setSort('published');
                }}
                className={`rounded-md px-3 py-2 text-left text-xs font-semibold transition-colors ${
                  filterStatus === option.key
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <span>{option.label}</span>
                <span className="ml-1 text-[11px] opacity-80">{option.count}</span>
              </button>
            ))}
          </div>

          <CategoryPicker
            categoryTree={categoryTree}
            value={filterCategory}
            onChange={onFilterCategoryChange}
            defaultOptionLabel="모든 카테고리"
            mode="filter"
            includeDescendants={filterCategoryIncludeDescendants}
            onIncludeDescendantsChange={onFilterCategoryIncludeDescendantsChange}
            recentStorageKey="hamlog:admin:sidebar-categories"
            triggerClassName="flex w-full items-center justify-between rounded-lg border border-[color:var(--border)] bg-[var(--surface)] px-4 py-2.5 text-sm text-[var(--text)] transition hover:border-[color:var(--accent)]"
            panelClassName="relative z-20 w-full rounded-xl border border-[color:var(--border)] bg-[var(--surface)] p-4"
          />

          {quickCategoryNodes.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {quickCategoryNodes.map(node => (
                <button
                  key={node.id}
                  type="button"
                  onClick={() => onFilterCategoryChange(node.name)}
                  className={`rounded px-2 py-1 text-[11px] transition-colors ${
                    normalizeCategoryKey(filterCategory) === normalizeCategoryKey(node.name)
                      ? 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {node.name} · {node.count}
                </button>
              ))}
            </div>
          )}

          {(filterStatus !== 'all' || filterCategory !== 'all') && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {filterStatus !== 'all' && (
                <button
                  type="button"
                  onClick={() => onFilterStatusChange('all')}
                  className="text-[11px] text-[var(--text-muted)] underline underline-offset-4 transition-colors hover:text-[var(--text)]"
                >
                  상태 해제
                </button>
              )}
              {filterCategory !== 'all' && (
                <button
                  type="button"
                  onClick={() => onFilterCategoryChange('all')}
                  className="text-[11px] text-[var(--text-muted)] underline underline-offset-4 transition-colors hover:text-[var(--text)]"
                >
                  카테고리 해제
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
