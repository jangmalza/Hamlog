import { DEFAULT_CATEGORY, normalizeCategoryKey } from '../../../utils/category';
import { flattenCategoryTree, getCategoryPathLabel, type CategoryNode, type CategoryTreeResult } from '../../../utils/categoryTree';
import type { CategoryPost, TransferMode } from '../../../api/categoryApi';
import { getDescendantIds } from './categoryTreeUtils';

const RECENT_LIMIT = 4;

export interface CategoryForm {
  id: string | null;
  name: string;
  parentId: string;
}

interface Props {
  tree: CategoryTreeResult;
  managed: Set<string>;
  form: CategoryForm;
  posts: CategoryPost[];
  busy: boolean;
  setForm: (next: CategoryForm) => void;
  save: () => void;
  cancel: () => void;
  close?: () => void;
  addChild: () => void;
  onPosts: (node: CategoryNode) => void;
  onPost: (id: string) => void;
  transfer: (mode: TransferMode, sources: CategoryNode[]) => void;
  dirty: boolean;
  error: string;
}

export default function CategoryDetailPanel({ tree, managed, form, posts, busy, setForm, save, cancel, close,
  addChild, onPosts, onPost, transfer, dirty, error }: Props) {
  const node = form.id ? tree.nodesById.get(form.id) : null;
  const auto = node && !managed.has(node.id);
  const fixed = node?.name === DEFAULT_CATEGORY;
  const related = node ? posts.filter(post => normalizeCategoryKey(post.category) === normalizeCategoryKey(node.name))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)) : [];
  const descendants = node ? getDescendantIds(node) : new Set();
  const duplicate = tree.nodesByKey.get(normalizeCategoryKey(form.name));
  const invalid = duplicate && duplicate.id !== form.id;
  return (
    <div className="ct-detail ct-editor">
      <div className="ct-detail-head">
        <h2>{node ? node.name : '새 카테고리'}</h2>
        {close && <button className="ct-link" disabled={busy} onClick={close}>닫기</button>}
      </div>
      {node && <p className="ct-muted">직속 글 {node.directCount}편 · 하위 {node.children.length}개 · 전체 글 {node.count}편</p>}
      {error && <p role="alert" className="ct-error">{error}</p>}
      {fixed ? <p className="ct-help">기본 분류입니다. 글을 다른 분류로 옮길 수 있습니다.</p> :
        <form onSubmit={event => { event.preventDefault(); save(); }}>
          {auto && <p className="ct-help">글에서 자동 감지한 이름입니다. 등록하면 위치와 이름을 관리할 수 있습니다.</p>}
          <label>이름
            <input className="ct-field" placeholder="카테고리 이름" autoFocus={!node} required value={form.name}
              disabled={busy || !!auto} aria-invalid={!!invalid}
              onChange={event => setForm({ ...form, name: event.target.value })} />
          </label>
          {invalid && <p className="ct-error">이미 존재하는 이름입니다.</p>}
          <label>상위 카테고리
            <select className="ct-field" value={form.parentId} disabled={busy}
              onChange={event => setForm({ ...form, parentId: event.target.value })}>
              <option value="">최상위</option>
              {flattenCategoryTree(tree.roots).filter(({ node: option }) => managed.has(option.id) &&
                option.name !== DEFAULT_CATEGORY && option.id !== form.id && !descendants.has(option.id)).map(({ node: option }) =>
                <option key={option.id} value={option.id}>{getCategoryPathLabel(option, tree.nodesById)}</option>)}
            </select>
          </label>
          <div className="ct-actions">
            <button type="submit" className="ct-button primary" disabled={busy || (!dirty && !auto) || invalid || !form.name.trim()}>
              {auto ? '관리 목록에 등록' : node ? '변경 저장' : '추가'}
            </button>
            {(dirty || !node) && <button className="ct-button" type="button" disabled={busy} onClick={cancel}>취소</button>}
          </div>
        </form>}
      {node && <>
        {!auto && <div className="ct-actions ct-separated">
          {!fixed && <button className="ct-link" disabled={busy} onClick={addChild}>하위 추가</button>}
          <button className="ct-link" disabled={busy} onClick={() => transfer('move', [node])}>글 이동</button>
          {!fixed && <>
            <button className="ct-link" disabled={busy} onClick={() => transfer('merge', [node])}>병합</button>
            <button className="ct-link danger" disabled={busy} onClick={() => transfer('delete', [node])}>삭제</button>
          </>}
        </div>}
        <div className="ct-separated ct-recent-section">
          <div className="ct-detail-head">
            <h3>최근 글</h3>
            <button className="ct-link" onClick={() => onPosts(node)} disabled={busy}>전체 글 보기</button>
          </div>
          <div className="ct-recent-list" style={{ gridTemplateRows: `repeat(${RECENT_LIMIT}, var(--ct-recent-height))` }}>
            {related.slice(0, RECENT_LIMIT).map(post => (
              <button key={post.id} title={post.title} className="ct-recent" disabled={busy} onClick={() => onPost(post.id)}>
                <span>{post.title.startsWith(`[${node.name}]`) ? post.title.slice(node.name.length + 2).trim() || post.title : post.title}</span>
                <small>{post.hasEdit ? '수정 초안' : post.status === 'draft' ? '초안' : !post.published ? '예약' : post.publishedAt.slice(0, 10)}</small>
              </button>
            ))}
            {!related.length && <p className="ct-help">직접 연결된 글이 없습니다.</p>}
          </div>
        </div>
      </>}
    </div>
  );
}
