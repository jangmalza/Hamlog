import ErrorBoundary from '../components/ErrorBoundary';
import LoadingSpinner from '../components/LoadingSpinner';
import { HomeHeader } from '../components/HomeHeader';
import { HomeFooter } from '../components/HomeFooter';
import '../components/home/home.css';
import { PostListSection } from '../components/home/PostListSection';

import { useSeo } from '../hooks/useSeo';
import { useSchema } from '../hooks/useSchema';
import { useHomeData } from '../hooks/useHomeData';
import { useHomePostFilter } from '../hooks/useHomePostFilter';
import { DEFAULT_SITE_DESCRIPTION, formatHomeTitle, resolveHomeKeywords } from '../../server/utils/siteIdentity.js';
import { resolveSiteBaseUrl } from '../utils/siteUrl';
import { SkipToContent } from '../components/SkipToContent';

const HomePage = () => {
    // 1. Data Fetching Hook
    const {
        profile,
        managedCategories,
        orders,
        posts,
        loading,
        error,
        fetchPosts,
        hasLoaded
    } = useHomeData();

    // 2. Filtering & Logic Hook
    const {
        selectedCategory,
        selectedTag,
        selectedSeries,
        clearReaderFilter,
        selectCategory,
        searchQuery,
        setSearchQuery,
        normalizedQuery,
        setIsComposing,
        searchLoading,
        searchError,
        searchActive,
        searchTotal,
        searchHasMore,
        loadMore,
        retrySearch,
        sortedPosts,
        popularPosts,
        recommendedPosts,
        filteredPosts,
        pinnedCount,
        categoryTree
    } = useHomePostFilter({ posts, managedCategories, orders });

    const homeTitle = formatHomeTitle(profile);
    const homeDescription = profile.description?.trim() || DEFAULT_SITE_DESCRIPTION;
    const homeKeywords = resolveHomeKeywords(profile);
    const configuredFavicon = profile.favicon?.trim();
    const homeFavicon = !configuredFavicon || configuredFavicon === '/avatar.jpg'
        ? '/favicon.svg'
        : configuredFavicon;
    const homeImage = profile.profileImage?.trim()
        || configuredFavicon
        || '/avatar.jpg';

    // 3. SEO Hook
    useSeo({
        title: homeTitle,
        description: homeDescription,
        image: homeImage,
        keywords: homeKeywords,
        // The base URL, never the current address with ?category=/&tag= filters.
        url: resolveSiteBaseUrl(profile.siteUrl),
        type: 'website',
        favicon: homeFavicon,
        twitterHandle: profile.social.twitter,
        robots: 'index, follow'
    });
    useSchema({ post: undefined });

    if (loading) {
        return (
            <div className="flex h-screen items-center justify-center bg-[var(--bg)]">
                <LoadingSpinner message="블로그 정보 불러오는 중..." />
            </div>
        );
    }

    return (
        <ErrorBoundary>
            <div className="public-site home-page flex min-h-screen flex-col text-[var(--text)]">
                <SkipToContent />
                <HomeHeader
                    profile={profile}
                    postCount={sortedPosts.length}
                    categoryCount={categoryTree.allNames.length}
                />

                <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
                    {!hasLoaded && !error && posts.length === 0 && (
                        <section className="mx-auto max-w-6xl px-4 py-12">
                            <LoadingSpinner message="글 불러오는 중..." />
                        </section>
                    )}

                    {error && posts.length === 0 && (
                        <section className="mx-auto max-w-6xl px-4 py-12">
                            <div className="py-6 text-center">
                                <p className="text-sm text-[var(--text-muted)]">{error}</p>
                                <button
                                    type="button"
                                    onClick={() => fetchPosts()}
                                    className="mt-4 min-h-11 rounded border border-[color:var(--border)] px-4 text-xs text-[var(--text)]"
                                >
                                    다시 시도
                                </button>
                            </div>
                        </section>
                    )}

                    <PostListSection
                        popularPosts={popularPosts}
                        recommendedPosts={recommendedPosts}
                        filteredPosts={filteredPosts}
                        pinnedCount={pinnedCount}
                        featuredPins={orders.featured?.pinned ?? 0}
                        categoryTree={categoryTree}
                        selectedCategory={selectedCategory}
                        selectedTag={selectedTag}
                        selectedSeries={selectedSeries}
                        searchQuery={searchQuery}
                        normalizedQuery={normalizedQuery}
                        searchLoading={searchLoading}
                        searchError={searchError}
                        searchActive={searchActive}
                        searchTotal={searchTotal}
                        searchHasMore={searchHasMore}
                        onLoadMore={() => void loadMore()}
                        onClearReaderFilter={clearReaderFilter}
                        hasLoaded={hasLoaded}
                        loading={loading}
                        error={error}
                        onSelectCategory={selectCategory}
                        onSearchChange={setSearchQuery}
                        onClearSearch={() => setSearchQuery('')}
                        onSearchCompositionChange={setIsComposing}
                        onRetrySearch={retrySearch}
                    />
                </main>

                <HomeFooter profile={profile} compact />
            </div>
        </ErrorBoundary>
    );
};

export default HomePage;
