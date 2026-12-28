import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { isPrerenderHandoffPending } from '../utils/prerenderState';
import type { Post } from '../data/blogData';
import { formatDate } from '../utils/formatDate';
import { buildImageVariantSrcSet, buildImageVariantUrl } from '../utils/imageUrl';
import SearchHighlight from './SearchHighlight';

interface PostCardProps {
  post: Post;
  variant?: 'home' | 'compact' | 'ranked' | 'recommended';
  index?: number;
  searchQuery?: string;
  searchExcerpt?: string;
  returnTo?: string;
}

// Sub-components
const CategoryBadge: React.FC<{ category?: string; className?: string }> = ({ category, className }) => (
  <span className={`text-xs font-semibold [overflow-wrap:anywhere] text-[var(--accent-strong)] ${className ?? ''}`}>
    {category ?? '미분류'}
  </span>
);

const PostMeta: React.FC<{ post: Post; className?: string }> = ({ post, className }) => {
  return (
    <p className={`text-xs tabular-nums text-[var(--text-muted)] ${className ?? ''}`}>
      {formatDate(post.publishedAt)}
    </p>
  );
};

const TagList: React.FC<{ tags: string[] }> = ({ tags }) => (
  <>
    {tags.map(tag => (
      <span
        key={tag}
        className="text-xs [overflow-wrap:anywhere] text-[var(--text-muted)]"
      >
        #{tag}
      </span>
    ))}
  </>
);

const PostViewCount: React.FC<{ views?: number }> = ({ views }) => {
  const normalizedViews = Number.isSafeInteger(views) && Number(views) >= 0 ? Number(views) : 0;
  const formattedViews = normalizedViews.toLocaleString('ko-KR');

  return (
    <span
      className="post-views ml-auto shrink-0 whitespace-nowrap text-[11px] tabular-nums text-[var(--text-muted)]"
      aria-label={`조회 ${formattedViews}회`}
      data-testid="post-view-count"
    >
      조회 {formattedViews}회
    </span>
  );
};

const PostImage = ({ post, home = false, index = 0 }: { post: Post; home?: boolean; index?: number }) => {
  if (!post.cover) return null;
  const srcSet = buildImageVariantSrcSet(post.cover, [
    { width: 160, height: 96, descriptor: '160w' },
    { width: 320, height: 192, descriptor: '320w' },
    { width: 640, height: 384, descriptor: '640w' },
    { width: 960, height: 576, descriptor: '960w' }
  ]);
  return (
    <div className={home ? 'home-thumbnail' : 'angular-control overflow-hidden rounded-lg md:h-24 md:w-40'}>
      <img
        src={buildImageVariantUrl(post.cover, { width: 320, height: 192 })}
        srcSet={srcSet}
        sizes={home ? '(max-width: 639px) 78px, 128px' : '(min-width: 768px) 160px, 100vw'}
        alt=""
        className={home ? 'h-full w-full object-cover' : 'h-full w-full object-cover transition duration-500 group-hover:scale-105'}
        width={320}
        height={192}
        loading={home && index < 3 ? 'eager' : 'lazy'}
      />
    </div>
  );
};

// Keep the stored title intact. Omit only a repeated category prefix on the home page.
function homeTitle(post: Post) {
  const prefix = `[${post.category}]`;
  if (!post.category || !post.title.startsWith(prefix)) return post.title;
  return post.title.slice(prefix.length).trimStart() || post.title;
}

const PostCard: React.FC<PostCardProps> = ({ post, variant = 'compact', index = 0, searchQuery, searchExcerpt, returnTo }) => {
  const [animateEntrance] = useState(() => !isPrerenderHandoffPending());
  const to = `/posts/${post.slug}`;

  if (variant === 'ranked' || variant === 'recommended') {
    return (
      <Link to={to} className="home-rank">
        {variant === 'ranked' && <span className="home-rank-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>}
        <div className="home-rank-text">
          <h3>{homeTitle(post)}</h3>
          <PostViewCount views={post.views} />
        </div>
      </Link>
    );
  }

  if (variant === 'home') {
    return (
      <Link to={to} state={{ returnTo }} className="home-post">
        <PostImage post={post} home index={index} />
        <div className="home-post-text">
          <h3><SearchHighlight text={searchQuery ? post.title : homeTitle(post)} query={searchQuery} /></h3>
          {(searchExcerpt || post.summary) && (
            <p className={searchQuery ? 'home-match' : 'home-summary'}>
              <SearchHighlight text={searchExcerpt || post.summary} query={searchQuery} />
            </p>
          )}
          <div className="home-meta">
            <span className="font-semibold text-[var(--accent-strong)]">{post.category || '미분류'}</span>
            <time dateTime={post.publishedAt}>{post.publishedAt.slice(0, 10).replaceAll('-', '.')}</time>
            <PostViewCount views={post.views} />
          </div>
        </div>
      </Link>
    );
  }

  return (
    <Link
      to={to}
      className={`group flex flex-col gap-2.5 border-b border-[color:var(--border)] py-5 ${animateEntrance ? 'animate-slide-up motion-reduce:animate-none' : ''}`}
      style={animateEntrance ? { animationDelay: `${Math.min(index, 8) * 60}ms` } : undefined}
    >
      <PostMeta post={post} />
      <div className="flex flex-col gap-3 md:flex-row">
        <PostImage post={post} />
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="space-y-2">
            <h3 className="break-words font-display text-lg font-bold leading-snug sm:text-xl text-[var(--text)] transition-colors group-hover:text-[var(--accent-strong)]">
              {post.title}
            </h3>
            <p className="line-clamp-2 break-words text-sm leading-relaxed text-[var(--text-muted)]">{post.summary}</p>
          </div>
          <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
              <CategoryBadge category={post.category} />
              <TagList tags={post.tags} />
            </div>
            <PostViewCount views={post.views} />
          </div>
        </div>
      </div>
    </Link>
  );
};

export default PostCard;
