import { postSortOptions, reviewLabels, type PostSort, type ReviewFilter } from '../../utils/adminPosts';
import { useMemo } from 'react';
import { normalizeCategoryKey } from '../../utils/category';
import SidebarFilters from './sidebar/SidebarFilters';
import SidebarListHeader from './sidebar/SidebarListHeader';
import SidebarPagination from './sidebar/SidebarPagination';
import SidebarPostList from './sidebar/SidebarPostList';
import SidebarSummary from './sidebar/SidebarSummary';
import type { AdminSidebarProps, StatusFilterOption } from './sidebar/types';

const ITEMS_PER_PAGE = 10;

export default function AdminSidebar({
  options,
  show,
  embedded = false,
  searchQuery,
  onSearchChange,
  filterStatus,
  onFilterStatusChange,
  filterCategory,
  onFilterCategoryChange,
  filterCategoryIncludeDescendants,
  onFilterCategoryIncludeDescendantsChange,
  page,
  onPageChange,
  onNew,
  onOpenTrash,
  onManage,
  saving,
  onSelect,
  filteredPosts,
  activeId,
  loading,
  error,
  onReload,
  totalCount,
  statusCount,
  categoryTree
}: AdminSidebarProps) {
  const quickCategoryNodes = useMemo(
    () =>
      [...categoryTree.roots]
        .filter(node => normalizeCategoryKey(node.name) !== normalizeCategoryKey('미분류'))
        .sort((left, right) => {
          if (right.count !== left.count) return right.count - left.count;
          return left.name.localeCompare(right.name, 'ko');
        })
        .slice(0, 4),
    [categoryTree.roots]
  );

  if (!show) {
    return null;
  }

  const totalPages = Math.ceil(filteredPosts.length / ITEMS_PER_PAGE);
  const paginatedPosts = filteredPosts.slice(
    (page - 1) * ITEMS_PER_PAGE,
    page * ITEMS_PER_PAGE
  );
  const statusFilters: StatusFilterOption[] = [
    { key: 'all', label: '전체', count: totalCount },
    { key: 'draft', label: '초안', count: statusCount.draft },
    { key: 'scheduled', label: '예약 대기', count: statusCount.scheduled },
    { key: 'published', label: '발행', count: statusCount.published }
  ];

  return (
    <aside className={`angular-panel flex min-w-0 flex-col gap-4 rounded-xl border border-[color:var(--border)] bg-[var(--surface)] p-4 ${
      embedded
        ? ''
        : '2xl:sticky 2xl:top-24 2xl:max-h-[calc(100vh-110px)] 2xl:overflow-y-auto'
    }`}>
      <SidebarSummary
        totalCount={totalCount}
        statusCount={statusCount}
        saving={saving}
        onNew={onNew}
      />

      <button type="button" className="min-h-9 rounded-md bg-[var(--accent-soft)] text-sm font-semibold text-[var(--accent-strong)]" onClick={onManage}>전체 글 관리</button>

      <SidebarFilters
        options={options}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        filterStatus={filterStatus}
        onFilterStatusChange={onFilterStatusChange}
        filterCategory={filterCategory}
        onFilterCategoryChange={onFilterCategoryChange}
        filterCategoryIncludeDescendants={filterCategoryIncludeDescendants}
        onFilterCategoryIncludeDescendantsChange={onFilterCategoryIncludeDescendantsChange}
        categoryTree={categoryTree}
        statusFilters={statusFilters}
        quickCategoryNodes={quickCategoryNodes}
      />

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select aria-label="글 정렬" className="min-h-9 grow rounded-md border border-[color:var(--border)] bg-[var(--surface)] px-2"
          value={options.sort} onChange={e => options.setSort(e.target.value as PostSort)}>
          {Object.entries(postSortOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <select aria-label="시리즈 필터" className="min-h-9 max-w-full min-w-24 flex-1 truncate rounded-md border border-[color:var(--border)] bg-[var(--surface)] px-2"
          value={options.series} onChange={e => options.setSeries(e.target.value)}>
          <option value="">모든 시리즈</option>
          {options.seriesNames.map(name => <option key={name}>{name}</option>)}
        </select>
        <select aria-label="점검 항목" className="min-h-9 grow rounded-md border border-[color:var(--border)] bg-[var(--surface)] px-2"
          value={options.review} onChange={e => options.setReview(e.target.value as ReviewFilter | '')}>
          <option value="">모든 점검 항목</option>
          {Object.entries(reviewLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <span className="text-[var(--text-muted)]">{filteredPosts.length}개 일치</span>
      </div>

      <SidebarListHeader page={page} totalPages={totalPages} onReload={onReload} />

      <SidebarPostList
        key={JSON.stringify([page, searchQuery, filterCategory, filterStatus, options.sort, options.series, options.review, filterCategoryIncludeDescendants])}
        options={options}
        loading={loading}
        error={error}
        onReload={onReload}
        posts={paginatedPosts}
        activeId={activeId}
        onSelect={onSelect}
      />

      <SidebarPagination page={page} totalPages={totalPages} onPageChange={onPageChange} />
      {onOpenTrash && <button type="button" onClick={onOpenTrash} className="min-h-11 rounded-lg border border-[color:var(--border)] px-3 text-sm text-[var(--text-muted)] hover:text-[var(--text)]">휴지통 열기</button>}
    </aside>
  );
}
