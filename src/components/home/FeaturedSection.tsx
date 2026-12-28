import type { Post } from '../../types/blog';
import PostCard from '../PostCard';

export const FeaturedSection = ({ posts, recommended = false, pinnedCount = 0 }: { posts: Post[]; recommended?: boolean; pinnedCount?: number }) => {
    if (!posts.length) return null;
    const heading = recommended ? 'recommended-heading' : 'popular-heading';
    return (
        <section id={recommended ? 'recommended' : 'spotlight'} aria-labelledby={heading}>
            <h2 id={heading} className="home-heading">{recommended ? '추천글' : '인기글'}</h2>
            <div className="home-ranking">
                {posts.map((post, index) => (
                    <PostCard key={post.id} post={post} variant={recommended ? 'recommended' : 'ranked'} index={index} pinned={index < pinnedCount} />
                ))}
            </div>
        </section>
    );
};
