import { useState } from 'react';
import { homeTitle } from '../../../utils/homeTitle';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { OrderPost } from '../../../api/postOrderApi';
import { buildImageVariantUrl } from '../../../utils/imageUrl';

export function OrderRow({ post, index, count, pinned, busy, move, toggle }: {
  post: OrderPost;
  index: number;
  count: number;
  pinned: number;
  busy: boolean;
  move: (from: number, to: number) => void;
  toggle: (index: number) => void;
}) {
  const fixed = index < pinned;
  const first = fixed ? 0 : pinned;
  const length = fixed ? pinned : count - pinned;
  const locked = length < 2;
  const { attributes, listeners, transform, transition, setNodeRef, setActivatorNodeRef, isDragging } = useSortable({
    id: post.id, data: { fixed }, disabled: busy || locked
  });
  const title = homeTitle(post);
  // Only the active picker needs every option on long lists.
  const [showRanks, setShowRanks] = useState(false);
  const ranks = showRanks || length <= 40 ? Array.from({ length }, (_, i) => first + i) : [index];
  const date = post.publishedAt.slice(0, 10).replaceAll('-', '.');
  const category = post.category || '미분류';
  return (
    <li ref={setNodeRef} className="po-row" data-pinned={fixed} data-dragging={isDragging}
      style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        className="po-grip" aria-label={title + ' 순서 이동'} disabled={busy || locked}
        onKeyDown={event => {
          if (!isDragging && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            move(index, index + (event.key === 'ArrowDown' ? 1 : -1));
          } else listeners?.onKeyDown?.(event);
        }}
        title={locked ? '같은 그룹에 이동할 글이 없습니다.' : '끌어서 이동하거나 위아래 방향키를 사용하세요.'}>
        <span aria-hidden="true" />
      </button>
      <label className="po-number">
        <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
        <select aria-label={title + ' 순번'} value={index} disabled={busy || locked}
          onFocus={() => setShowRanks(true)} onPointerDown={() => setShowRanks(true)} onBlur={() => setShowRanks(false)}
          onChange={event => move(index, Number(event.target.value))}>
          {ranks.map(pos =>
            <option key={pos} value={pos}>{pos + 1}번째</option>)}
        </select>
      </label>
      <div className="po-title">
        {post.cover && <img src={buildImageVariantUrl(post.cover, { width: 160, height: 96 })} alt="" loading="lazy" />}
        <div>
          <h3 title={post.title}>{title}</h3>
          <span className="po-meta">{category} &ensp; {date}</span>
        </div>
      </div>
      <span className="po-category">{category}</span>
      <time className="po-date" dateTime={post.publishedAt}>{date}</time>
      <button type="button" className="po-pin" role="switch" aria-label={title + ' 상단 고정'}
        aria-checked={fixed} title={fixed ? '고정 해제' : '상단 고정'} disabled={busy} onClick={() => toggle(index)}>
        <span />
      </button>
    </li>
  );
}
