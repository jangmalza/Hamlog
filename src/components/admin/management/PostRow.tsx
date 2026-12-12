import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Ellipsis, ExternalLink, Eye, FolderInput, History, Link2, Lock, PencilLine, Send, Star, Trash2 } from 'lucide-react';
import type { Post } from '../../../types/blog';
import { isPostVisible } from '../../../utils/postStatus';
import { buildImageVariantUrl } from '../../../utils/imageUrl';
import { formatSiteDate, getSiteTimeZone } from '../../../utils/siteTime';
import { selectPost, type SelectedPost } from '../../../api/managementApi';
import type { PendingAction } from './ManagementDialogs';

const clock = new Intl.DateTimeFormat('ko-KR', { timeZone: getSiteTimeZone(), hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function dateLabel(value?: string) {
  if (!value) return '—';
  if (value.length === 10) return value.replaceAll('-', '.');
  const millis = Date.parse(value);
  return Number.isFinite(millis) ? formatSiteDate(millis).replaceAll('-', '.') + ' ' + clock.format(millis) : '—';
}

interface Props {
  post: Post;
  selected: boolean;
  toggle: () => void;
  sort: string;
  edit: (id: string, history?: boolean) => void;
  preview: (target: SelectedPost) => void;
  act: (request: PendingAction) => void;
  onNotice: (text: string) => void;
}

export default function PostRow({ post, selected, toggle, sort, edit, preview, act, onNotice }: Props) {
  const item = post.editDraft ?? post;
  const visible = isPostVisible(post);
  const scheduled = !visible && post.status === 'scheduled';
  const date = sort === 'created' ? post.createdAt || post.publishedAt : sort === 'published' ? post.publishedAt : sort === 'scheduled' ? post.scheduledAt : post.updatedAt || post.publishedAt;
  const [position, setPosition] = useState<{ top: number; right: number; maxHeight: number }>();
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const url = '/posts/' + encodeURIComponent(post.slug);
  const close = () => { setPosition(undefined); trigger.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!position) return;
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setPosition(undefined); };
    const hide = (event: Event) => { if (event.target !== menu.current) setPosition(undefined); };
    window.addEventListener('pointerdown', outside);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('pointerdown', outside);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [position]);
  const copyLink = async () => {
    const link = new URL(url, window.location.origin).href;
    try { await navigator.clipboard.writeText(link); onNotice('공개 글 링크를 복사했습니다.'); }
    catch { window.prompt('아래 주소를 복사하세요.', link); }
  };
  const request = (action: PendingAction['action']) => act({ action, targets: [selectPost(post)], originalTitle: post.title });
  return <li className={`pm-row ${selected ? 'pm-selected' : ''}`}>
    <label className="pm-check">
      <input type="checkbox" aria-label={item.title + ' 선택'} checked={selected} onChange={toggle} />
    </label>
    <div className="pm-title">
      {item.cover && <img src={buildImageVariantUrl(item.cover, { width: 160, height: 96 })} loading="lazy" decoding="async"
        width="64" height="44" alt="" className="hidden h-11 w-16 shrink-0 rounded object-cover sm:block" />}
      <div className="min-w-0">
        <button className="flex max-w-full items-center gap-1.5 text-left text-sm font-semibold hover:text-[var(--accent-strong)] sm:text-base"
          onClick={() => edit(post.id)} title={item.title}>
          {item.featured && <Star size={14} className="shrink-0 fill-current text-[var(--accent)]" aria-label="인기글" />}
          <span className="line-clamp-2 [overflow-wrap:anywhere]">{item.title}</span>
        </button>
        {post.editDraft && <p className="mt-1 truncate text-xs text-[var(--text-muted)]" title={post.title}>
          {visible ? '공개본' : '예약본'} · {post.title}
        </p>}
        {item.series && <p className="mt-1 hidden truncate text-xs text-[var(--text-muted)] md:block">{item.series}{item.seriesOrder ? ` · ${item.seriesOrder}편` : ''}</p>}
      </div>
    </div>
    <span title={item.category} className="pm-category">
      {item.category || '미분류'}{item.series && <span className="md:hidden"> · {item.series}</span>}
    </span>
    <div className="pm-state">
      <span className={visible ? 'pm-live' : scheduled ? 'pm-scheduled' : ''}>{visible ? '발행' : scheduled ? '예약' : '초안'}</span>
      {post.editDraft && <span className="pm-edit">수정 초안</span>}
    </div>
    <span className="pm-views"><Eye size={13} className="md:hidden" aria-label="조회수" />{(post.views ?? 0).toLocaleString('ko-KR')}</span>
    <div className="pm-date">
      <span>{dateLabel(date)}<span className="md:hidden"> {sort === 'created' ? '작성' : sort === 'published' ? '발행일' : sort === 'scheduled' ? '예약' : '수정'}</span></span>
      {scheduled && sort !== 'scheduled' && <span className="text-[var(--accent-strong)]">예약 {dateLabel(post.scheduledAt)}</span>}
    </div>
    <div ref={root} className="pm-more" onKeyDown={event => {
      if (event.key === 'Escape') close();
    }} onBlur={event => { if (!root.current?.contains(event.relatedTarget)) setPosition(undefined); }}>
      <button type="button" className="pm-icon" ref={trigger} aria-label={item.title + ' 작업'} aria-expanded={!!position}
        onClick={event => {
          if (position) return close();
          const rect = event.currentTarget.getBoundingClientRect();
          const height = Math.min(412, window.innerHeight - 24);
          setPosition({ top: Math.max(12, Math.min(rect.bottom + 5, window.innerHeight - height - 12)),
            right: Math.max(10, window.innerWidth - rect.right), maxHeight: height });
        }}><Ellipsis size={19} /></button>
      {position && <div ref={menu} className="pm-menu" style={position} role="group" aria-label="글 작업" onClick={close}>
        <button onClick={() => edit(post.id)}><PencilLine />편집</button>
        <button onClick={() => preview(selectPost(post))}><Eye />미리보기</button>
        {visible && <>
          <a href={url} target="_blank" rel="noreferrer"><ExternalLink />공개 글 보기</a>
          <button onClick={() => void copyLink()}><Link2 />링크 복사</button>
        </>}
        <button onClick={() => request('duplicate')}><Copy />복제</button>
        <button onClick={() => edit(post.id, true)}><History />수정 이력</button>
        {post.editDraft ? <button onClick={() => edit(post.id)}><Check />수정 초안 확인</button> : <>
          <button onClick={() => request('category')}><FolderInput />카테고리 이동</button>
          {!visible && <button onClick={() => request('publish')}><Send />공개 발행</button>}
          {post.status !== 'draft' && <button onClick={() => request('private')}><Lock />비공개 전환</button>}
        </>}
        <button className="text-[var(--danger)]" onClick={() => request('trash')}><Trash2 />휴지통 이동</button>
      </div>}
    </div>
  </li>;
}
