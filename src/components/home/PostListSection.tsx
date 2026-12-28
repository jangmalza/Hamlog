import { useState } from 'react';
import { FeaturedSection } from './FeaturedSection';
import PostCard from '../PostCard';
import { CategorySidebar } from '../CategorySidebar';
import { useLocation } from 'react-router-dom';
import type { SearchPost } from '../../types/search';
import { flattenCategoryTree, type CategoryTreeResult } from '../../utils/categoryTree';

interface PostListSectionProps {
    popularPosts: SearchPost[];
    recommendedPosts: SearchPost[];
    filteredPosts: SearchPost[];
    pinnedCount: number;
    featuredPins: number;
    categoryTree: CategoryTreeResult;
    selectedCategory: string | null;
    selectedTag: string | null;
    selectedSeries: string | null;
    searchQuery: string;
    normalizedQuery: string;
    searchLoading: boolean;
    searchError: string;
    searchActive: boolean;
    searchTotal: number;
    searchHasMore: boolean;
    onLoadMore: () => void;
    onClearReaderFilter: (filter: 'tag' | 'series') => void;
    hasLoaded: boolean;
    loading: boolean;
    error: string | null;
    onSelectCategory: (id: string | null) => void;
    onSearchChange: (query: string) => void;
    onClearSearch: () => void;
    onSearchCompositionChange: (composing: boolean) => void;
    onRetrySearch: () => void;
}

export const PostListSection = ({
    popularPosts,
    recommendedPosts,
    filteredPosts,
    pinnedCount,
    featuredPins,
    categoryTree,
    selectedCategory,
    selectedTag,
    selectedSeries,
    searchQuery,
    normalizedQuery,
    searchLoading,
    searchError,
    searchActive,
    searchTotal,
    searchHasMore,
    onLoadMore,
    onClearReaderFilter,
    hasLoaded,
    loading,
    error,
    onSelectCategory,
    onSearchChange,
    onClearSearch,
    onSearchCompositionChange,
    onRetrySearch
}: PostListSectionProps) => {
    const [listView, setListView] = useState(false);
    const location = useLocation();
    const returnTo = `${location.pathname}${location.search}#writing`;
    return (
        <div className={`home-wrap home-browse${listView ? ' home-list' : ''}`}>
            <div className="home-sidebar">
                {!searchActive && !selectedCategory && <>
                    <FeaturedSection posts={popularPosts} />
                    <FeaturedSection posts={recommendedPosts} recommended pinnedCount={featuredPins} />
                </>}
                <CategorySidebar compact categoryTree={categoryTree} selectedCategory={selectedCategory}
                    onSelectCategory={onSelectCategory} />
            </div>
            <section id="writing" aria-labelledby="writing-heading" className="min-w-0">
                <div className="home-toolbar">
                    <div className="flex items-center gap-2">
                        <h2 id="writing-heading" className="home-heading">
                            {normalizedQuery ? '검색 결과' : selectedSeries ? '시리즈 글' : selectedTag ? '태그 글' : '전체 글'}
                        </h2>
                        <span className="text-[14px] font-semibold tabular-nums text-[var(--accent-strong)]">
                            {searchLoading && filteredPosts.length === 0 ? '검색 중' : searchError && filteredPosts.length === 0 ? '검색 실패' : searchTotal}
                        </span>
                    </div>
                    <div className="home-search">
                        <label htmlFor="post-search" className="sr-only">글 검색</label>
                        <input
                            id="post-search"
                            type="search"
                            value={searchQuery}
                            maxLength={120}
                            onChange={event => onSearchChange(event.target.value)}
                            onCompositionStart={() => onSearchCompositionChange(true)}
                            onCompositionEnd={event => {
                                onSearchChange(event.currentTarget.value);
                                onSearchCompositionChange(false);
                            }}
                            aria-describedby="post-search-status"
                            aria-controls="post-search-results"
                            placeholder="제목, 본문, 태그 검색"
                            className="min-w-0 flex-1 bg-transparent text-[var(--text)] focus-visible:outline-none [&::-webkit-search-cancel-button]:hidden"
                        />
                        {searchQuery && (
                            <button type="button" onClick={onClearSearch} aria-label="검색 초기화"
                                className="min-h-8 shrink-0 px-1 text-xs text-[var(--text-muted)] hover:text-[var(--text)] focus-visible:outline-offset-[-4px]">
                                지우기
                            </button>
                        )}
                    </div>
                    <select aria-label="카테고리 선택" className="home-filter" value={selectedCategory || ''}
                        onChange={event => onSelectCategory(event.target.value || null)}>
                        <option value="">{selectedCategory ? '전체 글' : '카테고리'}</option>
                        {flattenCategoryTree(categoryTree.roots).map(({ node, depth }) => (
                            <option value={node.name} key={node.id}>{'　'.repeat(depth)}{node.name}</option>
                        ))}
                    </select>
                    <div role="group" aria-label="글 보기 방식" className="home-views">
                        <button type="button" aria-pressed={!listView} onClick={() => setListView(false)}>요약형</button>
                        <button type="button" aria-pressed={listView} onClick={() => setListView(true)}>목록형</button>
                    </div>
                </div>
                <div>
                    <p id="post-search-status" role="status" aria-live="polite" className={searchActive ? 'mt-3 text-xs text-[var(--text-muted)] sm:text-right' : 'sr-only'}>
                        {searchLoading ? filteredPosts.length > 0 ? '추가 결과를 불러오고 있습니다.' : '조건에 맞는 글을 검색하고 있습니다.'
                            : searchError ? filteredPosts.length > 0 ? '추가 결과를 불러오지 못했습니다. 표시된 글은 유지됩니다.' : '검색을 완료하지 못했습니다. 다시 시도해 주세요.'
                                : searchActive ? `총 ${searchTotal}편 중 ${filteredPosts.length}편 표시 · ${normalizedQuery ? '관련도 순' : selectedSeries && filteredPosts.some(post => post.seriesOrder) ? '시리즈 순서' : '최신 발행일 순'}`
                                    : '제목뿐 아니라 본문에 있는 명령어와 오류 메시지도 찾을 수 있습니다.'}
                    </p>
                    {(selectedTag || selectedSeries) && <div aria-label="선택한 읽기 조건" className="mt-3 flex flex-wrap gap-2">
                        {selectedTag && <button type="button" onClick={() => onClearReaderFilter('tag')} aria-label={`태그 ${selectedTag} 해제`}
                            className="min-h-11 max-w-full break-words rounded bg-[var(--accent-soft)] px-3 py-2 text-left text-xs text-[var(--accent-strong)]">
                            태그 #{selectedTag} · 해제
                        </button>}
                        {selectedSeries && <button type="button" onClick={() => onClearReaderFilter('series')} aria-label={`시리즈 ${selectedSeries} 해제`}
                            className="min-h-11 max-w-full break-words rounded bg-[var(--accent-soft)] px-3 py-2 text-left text-xs text-[var(--accent-strong)]">
                            시리즈 {selectedSeries} · 해제
                        </button>}
                    </div>}
                </div>
                <div id="post-search-results" className="min-w-0 space-y-4" aria-busy={searchLoading}>
                    {searchError && (
                        <div role="alert" className="py-6 text-center">
                            <p className="break-words text-sm text-[var(--text-muted)]">{searchError}</p>
                            <button type="button" onClick={onRetrySearch}
                                className="mt-4 min-h-11 rounded border border-[color:var(--border)] px-4 text-sm text-[var(--text)]">
                                {filteredPosts.length > 0 ? '추가 결과 다시 시도' : '검색 다시 시도'}
                            </button>
                        </div>
                    )}
                    {filteredPosts.length > 0 && (
                        <div>
                            {filteredPosts.map((post, index) => (
                                <PostCard key={post.id} post={post} variant="home" index={index} pinned={index < pinnedCount}
                                    searchQuery={normalizedQuery} searchExcerpt={post.searchExcerpt} returnTo={returnTo} />
                            ))}
                        </div>
                    )}

                    {searchHasMore && !searchError && <div className="flex justify-center py-3">
                        <button type="button" onClick={onLoadMore} disabled={searchLoading}
                            className="min-h-11 rounded-lg border border-[color:var(--border)] bg-[var(--surface)] px-6 py-2 text-sm text-[var(--text)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
                            {searchLoading ? '불러오는 중…' : '더 보기'}
                        </button>
                    </div>}

                    {filteredPosts.length === 0 && hasLoaded && !loading && !error && !searchLoading && !searchError && (
                        <div className="py-10 text-center">
                            <h3 className="font-display text-lg font-semibold">
                                조건에 맞는 글이 없어요
                            </h3>
                            <p className="mt-2 text-sm text-[var(--text-muted)]">
                                카테고리·태그·시리즈 조건을 해제하거나 검색어를 바꿔 다시 확인해 보세요.
                            </p>
                            <div className="mt-6 flex flex-wrap justify-center gap-2">
                                {selectedCategory && (
                                    <button
                                        type="button"
                                        onClick={() => onSelectCategory(null)}
                                        className="min-h-11 rounded border border-[color:var(--border)] px-4 text-xs text-[var(--text-muted)]"
                                    >
                                        카테고리 해제
                                    </button>
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </section>
        </div>
    );
};
