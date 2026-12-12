import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Post } from '../types/blog';

interface PostArticleHeaderProps {
  post: Pick<Post, 'title' | 'summary' | 'autoSummary' | 'tags'>;
  readOnly?: boolean;
  children?: ReactNode;
}

const tagClassName = 'inline-flex min-h-11 max-w-full items-center break-words';

export default function PostArticleHeader({ post, readOnly = false, children }: PostArticleHeaderProps) {
  return (
    <header className="border-b border-[color:var(--border)] pb-7">
      {children}

      <h1 className={`${children ? 'mt-4 ' : ''}break-keep font-display text-[1.02rem] font-semibold leading-[1.45] tracking-[-0.025em] text-[var(--text)] sm:text-[1.35rem] lg:text-[1.75rem]`}>
        {post.title}
      </h1>

      {!post.autoSummary && post.summary && post.summary !== '요약이 없습니다.' && (
        <p className="post-summary mt-3 text-sm leading-7 text-[var(--text-muted)]">
          {post.summary}
        </p>
      )}

      {post.tags.length > 0 && (
        <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--text-muted)]">
          {post.tags.map(tag => readOnly ? (
            <span key={tag} className={tagClassName}>#{tag}</span>
          ) : (
            <Link
              key={tag}
              to={`/?${new URLSearchParams({ tag })}#writing`}
              className={`${tagClassName} hover:text-[var(--accent-strong)] hover:underline`}
            >
              #{tag}
            </Link>
          ))}
        </div>
      )}
    </header>
  );
}
