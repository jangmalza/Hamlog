import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getSiteTimeZone } from '../../../utils/siteTime';
import CommentFilters from './CommentFilters';
import CommentRow from './CommentRow';
import { useCommentList } from './useCommentList';
import './comments.css';

export default function CommentModerationSection() {
  const { query, data, posts, change, refresh, act, disabled, loading, busy, needsRefresh, error, notice } = useCommentList();
  const [deleteTarget, setDeleteTarget] = useState<string>();
  const [highlight, setHighlight] = useState<string>();
  const list = useRef<HTMLUListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const anchor = useRef<{ id: string; index: number; top: number }>();
  const previousPage = useRef(query.page);
  const lastFocus = useRef('');
  const page = data?.page ?? query.page;
  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const time = useMemo(() => new Intl.DateTimeFormat('ko-KR', {
    timeZone: getSiteTimeZone(), year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }), []);

  useEffect(() => { setDeleteTarget(undefined); }, [query]);
  useEffect(() => {
    if (!highlight) return;
    const timer = setTimeout(() => setHighlight(undefined), 3200);
    return () => clearTimeout(timer);
  }, [highlight]);

  useLayoutEffect(() => {
    if (!data || busy || loading) return;
    const rows = list.current!;
    const topChanged = previousPage.current !== page;
    previousPage.current = page;
    const target = query.focusId ?? '';
    const locate = target && target !== lastFocus.current;
    lastFocus.current = target;

    // Retain the visual position of the action, even if filtering removed its row.
    const saved = anchor.current;
    anchor.current = undefined;
    if (saved) {
      const item = document.getElementById('cm-row-' + saved.id)
        ?? rows.children.item(Math.min(saved.index, rows.children.length - 1)) as HTMLElement | null;
      if (!item) {
        heading.current?.focus();
        return;
      }
      const offset = item.getBoundingClientRect().top - saved.top;
      if (Math.abs(offset) > 1) window.scrollBy({ top: offset, behavior: 'instant' });
      const control = item.querySelector<HTMLButtonElement>('.cm-toggle:enabled');
      (control ?? item).focus({ preventScroll: true });
      return;
    }
    if (locate) {
      const item = document.getElementById('cm-row-' + target);
      if (item) {
        setHighlight(target);
        item.focus({ preventScroll: true });
        item.scrollIntoView({ block: 'center', behavior: 'instant' });
        return;
      }
    }
    // A debounced search on a later page also changes the page number.
    // Keep focus in the input so the next keystroke still edits the query.
    if (topChanged && !document.activeElement?.closest('.cm-filters')) {
      const first = rows.firstElementChild as HTMLElement | null;
      first?.focus({ preventScroll: true });
      first?.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  }, [data, page, query.focusId, busy, loading]);

  const focusMissing = query.focusId && data && !data.comments.some(c => c.id === query.focusId);
  return <section aria-labelledby="comment-moderation-title" className="cm-page">
    <header className="cm-heading">
      <h1 ref={heading} id="comment-moderation-title" tabIndex={-1}>댓글 관리</h1>
      {data && <span>총 {data.total}개</span>}
      <button type="button" onClick={() => { setDeleteTarget(undefined); void refresh(); }}
        disabled={loading || !!busy} aria-label="댓글 새로고침">새로고침</button>
    </header>
    <CommentFilters query={query} counts={data?.counts} posts={posts} busy={!!busy} change={change} />
    {error && <div className="cm-error" role="alert">
      <p>{error} {needsRefresh && data && '이전 조회 결과입니다.'}</p>
      {needsRefresh && <button type="button" onClick={() => void refresh()} disabled={loading || !!busy}>댓글 목록 다시 시도</button>}
    </div>}
    {notice && <p role="status" className="cm-notice">{notice}</p>}
    {loading && <p role="status" className={data ? 'sr-only' : 'cm-empty'}>댓글 목록을 불러오는 중입니다.</p>}
    {focusMissing && !error && <p className="cm-info">선택한 댓글을 찾지 못했습니다. 댓글이 삭제되었을 수 있습니다.</p>}
    <ul ref={list} aria-label="관리할 댓글" aria-busy={loading || !!busy} className="cm-list">
      {data?.comments.map((comment, index) => <CommentRow key={comment.id} comment={comment} time={time}
        disabled={disabled} focused={highlight === comment.id}
        processing={busy?.id === comment.id ? busy.remove ? 'delete' : 'toggle' : undefined}
        confirming={deleteTarget === comment.id}
        confirm={open => setDeleteTarget(open ? comment.id : undefined)}
        act={async remove => {
          const item = list.current!.children[index];
          anchor.current = { id: comment.id, index, top: item.getBoundingClientRect().top };
          if (await act(comment, remove)) setDeleteTarget(undefined);
        }} />)}
    </ul>
    {!loading && !error && data?.comments.length === 0 &&
      <p className="cm-empty">{posts.length ? '선택한 조건에 맞는 댓글이 없습니다.' : '아직 등록된 댓글이 없습니다.'}</p>}
    {data && data.total > 0 && <nav aria-label="댓글 페이지" className="cm-pages">
      <button type="button" disabled={loading || !!busy || page <= 1}
        onClick={() => change({ page: page - 1 })}>이전 댓글</button>
      <span aria-live="polite">{page} / {totalPages} 페이지</span>
      <button type="button" disabled={loading || !!busy || !data.hasMore}
        onClick={() => change({ page: page + 1 })}>다음 댓글</button>
    </nav>}
  </section>;
}
