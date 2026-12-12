import { TrendingUp } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import PostCard from '../PostCard';
import type { Post } from '../../types/blog';

interface FeaturedSectionProps {
    posts: Post[];
}

export const FeaturedSection = ({ posts }: FeaturedSectionProps) => {
    const wide = useMediaQuery('(min-width: 1024px)');
    if (posts.length === 0) return null;

    const ranked = !wide || posts.length === 1;
    const layout = ranked ? 'mt-3 divide-y divide-[color:var(--border)]'
        : posts.length === 3 ? 'mt-5 grid grid-cols-3 gap-8' : 'mt-5 grid grid-cols-2 gap-8';
    return (
        <section id="spotlight" aria-labelledby="popular-heading" className="mx-auto max-w-6xl px-4">
            <div className="border-b border-[color:var(--border-strong)] py-7 sm:py-10">
                <div className="flex items-center gap-2.5">
                    <TrendingUp className="text-[var(--accent)]" size={21} aria-hidden="true" />
                    <h2 id="popular-heading" className="font-display text-xl font-bold">인기글</h2>
                    <span className="text-sm tabular-nums text-[var(--text-muted)]">{posts.length}편</span>
                </div>
                <div className={layout}>
                    {posts.map((post, index) => (
                        <PostCard key={post.id} post={post} variant={ranked ? 'ranked' : 'featured'} index={index} />
                    ))}
                </div>
            </div>
        </section>
    );
};
