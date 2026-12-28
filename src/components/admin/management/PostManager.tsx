import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Files, PenLine, Trash2, X } from 'lucide-react';
import { actionNames, selectPost, type Action, type SelectedPost } from '../../../api/managementApi';
import PostTrashDialog from '../post/PostTrashDialog';
import { ActionDialog, Preview, type PendingAction } from './ManagementDialogs';
import { useManagementList } from './useManagementList';
import PostFilters from './PostFilters';
import PostRow from './PostRow';
import './postManager.css';

interface Props {
  onEdit: (id: string, history?: boolean) => void;
  onNew: () => void;
  onOrder: () => void;
  onChanged: () => void;
}

const bulk: Action[] = ['category', 'addTags', 'removeTags', 'series', 'private', 'trash'];

export default function PostManager({ onEdit, onNew, onOrder, onChanged }: Props) {
  const { data, loading, error, filters, update, refresh, selection, setSelection, selectAll, selecting } = useManagementList();
  const [trash, setTrash] = useState(false);
  const [preview, setPreview] = useState<SelectedPost>();
  const [request, setRequest] = useState<PendingAction>();
  const [notice, setNotice] = useState('');
  const pageCheck = useRef<HTMLInputElement>(null);
  const rows = data?.posts ?? [];
  const total = data?.total ?? 0;
  const page = data?.page ?? 1;
  const pageSize = data?.pageSize ?? 20;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const first = Math.max(1, Math.min(page - 2, pages - 4));
  const checked = rows.filter(post => selection.has(post.id)).length;
  useEffect(() => {
    if (pageCheck.current) pageCheck.current.indeterminate = checked > 0 && checked < rows.length;
  }, [checked, rows.length, error]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const change = (ids: string[]) => {
    setSelection(prev => {
      const next = new Map(prev);
      ids.forEach(id => next.delete(id));
      return next;
    });
    onChanged();
    refresh();
  };
  const dateHeading = filters.sort === 'created' ? '작성일' : filters.sort === 'published' ? '발행일' : filters.sort === 'scheduled' ? '예약일' : '수정일';
  const filtered = Boolean(filters.q || filters.status || filters.category || filters.from || filters.to || filters.featured || filters.tag || filters.series || filters.review);

  return <section className="post-manager" aria-labelledby="management-title">
    <div className="pm-head flex-wrap">
      <h1 id="management-title" tabIndex={-1}>글 관리</h1>
      <button className="pm-button" onClick={onOrder}>순서 편집</button>
      <button className="pm-button" onClick={() => setTrash(true)}><Trash2 size={16} />휴지통</button>
      <button className="pm-primary" onClick={onNew}><PenLine size={16} />새 글 작성</button>
    </div>
    <PostFilters filters={filters} data={data} refresh={refresh} update={update} loading={loading} />
    {notice && <p role="status" className="mb-3 text-sm text-[var(--accent-strong)]">{notice}</p>}
    {selection.size > 0 && <div className="pm-bulk">
      <strong>{selection.size}개 선택</strong>
      <button onClick={() => void selectAll()} disabled={loading || selecting || !total} className="underline underline-offset-4">
        {selecting ? '선택 중…' : `결과 ${total}개 전체 선택`}
      </button>
      <select aria-label="일괄 작업" disabled={loading || selecting || !!error} value="" className="pm-field" onChange={event => {
        const action = event.target.value as Action;
        if (action) setRequest({ action, targets: Array.from(selection.values()) });
      }}>
        <option value="">일괄 작업</option>
        {bulk.map(action => <option key={action} value={action}>{actionNames[action]}</option>)}
      </select>
      <button aria-label="선택 취소" className="pm-icon" disabled={selecting} onClick={() => setSelection(new Map())}><X size={17} /></button>
    </div>}
    {error ? <div role="alert" className="py-12 text-center text-sm">
      <p className="mb-4">{error}</p><button className="pm-button" onClick={refresh}>다시 시도</button>
    </div> : <>
      <div aria-busy={loading} className="pm-list">
        <div className="pm-row pm-columns">
          <label className="pm-check"><input ref={pageCheck} type="checkbox" aria-label="현재 페이지 전체 선택"
            disabled={!rows.length || loading || selecting} checked={!!rows.length && checked === rows.length}
            onChange={event => {
              const next = new Map(selection);
              for (const row of rows) {
                if (event.target.checked) next.set(row.id, selectPost(row));
                else next.delete(row.id);
              }
              setSelection(next);
            }} /></label>
          <span className="pm-title"><span>제목</span><span className="ml-2 font-normal" aria-live="polite">{loading ? '조회 중…' : `${total}편`}</span></span>
          <span className="pm-category">카테고리</span><span className="pm-state">상태</span>
          <span className="pm-views">조회수</span><span className="pm-date">{dateHeading}</span><span className="pm-more">작업</span>
        </div>
        <ul ref={node => { if (node) node.inert = loading || selecting; }} className={loading ? 'opacity-50' : ''}>
          {rows.map(post => <PostRow key={post.id} post={post} selected={selection.has(post.id)} sort={filters.sort || 'updated'}
            edit={onEdit} preview={setPreview} act={setRequest} onNotice={setNotice}
            toggle={() => {
              const next = new Map(selection);
              if (next.has(post.id)) next.delete(post.id);
              else next.set(post.id, selectPost(post));
              setSelection(next);
            }} />)}
        </ul>
        {!rows.length && !loading && <div className="grid justify-items-center gap-3 py-16 text-sm text-[var(--text-muted)]">
          <Files size={28} />
          {filtered ? '조건에 맞는 글이 없습니다.' : '아직 작성한 글이 없습니다.'}
          {filtered && <button className="pm-button" onClick={() => update({}, true)}>전체 글 보기</button>}
        </div>}
      </div>
      <div className="pm-foot">
        <span>{total ? `${(page - 1) * pageSize + 1}–${(page - 1) * pageSize + rows.length} / ${total}편` : '0편'}</span>
        <nav aria-label="글 관리 페이지">
          <button className="pm-icon" aria-label="이전 페이지" disabled={page <= 1 || loading} onClick={() => update({ page: String(page - 1) })}><ChevronLeft size={16} /></button>
          {Array.from({ length: Math.min(5, pages) }, (_, i) => first + i).map(num =>
            <button key={num} aria-current={num === page ? 'page' : undefined} disabled={loading} className="pm-icon"
              onClick={() => update({ page: String(num) })}>{num}</button>)}
          <button className="pm-icon" aria-label="다음 페이지" disabled={page >= pages || loading} onClick={() => update({ page: String(page + 1) })}><ChevronRight size={16} /></button>
        </nav>
        <select className="pm-field" aria-label="페이지당 글 수" value={filters.size || '20'} onChange={e => update({ size: e.target.value })}>
          {[10, 20, 50, 100].map(num => <option value={num} key={num}>{num}개씩</option>)}
        </select>
      </div>
    </>}
    {preview && <Preview target={preview} close={() => setPreview(undefined)} />}
    {request && data && <ActionDialog data={data} request={request} close={() => setRequest(undefined)} onComplete={change} onEdit={onEdit} />}
    {trash && <PostTrashDialog onClose={() => setTrash(false)} onDeleted={id => change([id])}
      onRestored={post => { change([post.id]); update({ status: 'draft', sort: 'updated' }, true); }}
      onEdit={post => onEdit(post.id)} />}
  </section>;
}
