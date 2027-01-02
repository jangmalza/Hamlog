import { useEffect, useState } from 'react';
import type { CommentModerationPage, CommentQuery } from '../../../types/comment';
import { visibilityLabels, visibilityTabs } from './useCommentList';

interface Props {
  query: CommentQuery;
  counts?: CommentModerationPage['counts'];
  posts: CommentModerationPage['posts'];
  busy: boolean;
  change: (patch: Partial<CommentQuery>) => void;
}

export default function CommentFilters({ query, counts, posts, busy, change }: Props) {
  const [text, setText] = useState(query.q ?? '');
  const [composing, setComposing] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const dateFilter = !!(query.from || query.to);
  const inTrash = query.visibility === 'deleted';
  const filtered = Boolean(query.q || query.postId || dateFilter
    || query.sort === 'oldest' || query.pageSize !== 20);

  useEffect(() => { setText(query.q ?? ''); }, [query.q]);
  useEffect(() => {
    if (busy || composing || text.trim() === query.q) return;
    const timer = window.setTimeout(() => change({ q: text.trim() }), 300);
    return () => clearTimeout(timer);
  }, [busy, text, composing, change, query.q]);

  const postPicker = <select aria-label="게시글 선택" value={query.postId}
    onChange={e => change({ postId: e.target.value })}>
    <option value="">모든 게시글</option>
    {query.postId && !posts.some(item => item.id === query.postId) &&
      <option value={query.postId}>선택한 게시글</option>}
    {posts.map(post => <option key={post.id} value={post.id}>{post.title || '제목 없는 글'}</option>)}
  </select>;
  const sortPicker = <select aria-label="댓글 정렬" value={query.sort}
    onChange={e => change({ sort: e.target.value === 'oldest' ? 'oldest' : 'newest' })}>
    <option value="newest">최신순</option>
    <option value="oldest">오래된순</option>
  </select>;
  const sizePicker = <select aria-label="페이지당 댓글 수" value={query.pageSize}
    onChange={e => change({ pageSize: Number(e.target.value) })}>
    <option value="20">20개씩</option>
    <option value="50">50개씩</option>
  </select>;

  return <fieldset className="cm-filters" disabled={busy}>
    <legend className="sr-only">댓글 검색 및 필터</legend>
    {inTrash ? <p className="cm-trash-note">복원하면 삭제 전 숨김 상태가 유지됩니다. 영구삭제한 댓글은 복구할 수 없습니다.</p>
      : <nav className="cm-tabs" aria-label="댓글 표시 상태">
      {visibilityTabs.map(status => <button key={status} type="button"
        aria-pressed={query.visibility === status}
        onClick={() => change({ visibility: status })}>
        {visibilityLabels[status]} <small>{counts?.[status] ?? '–'}</small>
      </button>)}
    </nav>}
    <div className="cm-tools">
      <input type="search" aria-label="댓글 검색" placeholder="댓글 내용, 작성자, 글 제목 검색" maxLength={120}
        value={text} onChange={e => setText(e.target.value)}
        onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            change({ q: text.trim() });
          }
        }} />
      <button type="button" aria-controls="cm-options" aria-expanded={showFilters}
        className="cm-filter-toggle" onClick={() => setShowFilters(value => !value)}>
        <span className="cm-wide">작성 기간</span>
        <span className="cm-narrow">필터</span>
      </button>
      <div id="cm-options" className="cm-options" data-open={showFilters}>
        {postPicker}
        {sortPicker}
        {sizePicker}
        {showFilters && <div className="cm-period">
          <label>시작일<input type="date" value={query.from} max={query.to || '9999-12-31'}
            onChange={e => change({ from: e.target.value })} /></label>
          <label>종료일<input type="date" value={query.to} min={query.from || '0001-01-01'} max="9999-12-31"
            onChange={e => change({ to: e.target.value })} /></label>
          {dateFilter && <button type="button" onClick={() => change({ from: '', to: '' })}>기간 해제</button>}
        </div>}
      </div>
    </div>
    {filtered && <div className="cm-applied">
      {query.postId && <span>{posts.find(item => item.id === query.postId)?.title || '선택한 게시글'}</span>}
      {dateFilter && <span>{query.from || '처음'} ~ {query.to || '오늘'}</span>}
      {(query.sort === 'oldest' || query.pageSize !== 20) && <span className="cm-narrow">
        {query.sort === 'oldest' ? '오래된순' : '최신순'} · {query.pageSize}개씩
      </span>}
      <button type="button" onClick={() => {
        setText('');
        change({ visibility: inTrash ? 'deleted' : 'all', postId: '', q: '', from: '', to: '', sort: 'newest', pageSize: 20 });
      }}>필터 초기화</button>
    </div>}
  </fieldset>;
}
