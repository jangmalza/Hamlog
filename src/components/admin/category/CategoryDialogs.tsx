import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CategoryChange, CategoryPost, CategorySnapshot, TransferMode } from '../../../api/categoryApi';
import { DEFAULT_CATEGORY, normalizeCategoryKey } from '../../../utils/category';
import { buildCategoryTree, flattenCategoryTree, getCategoryPathLabel, type CategoryNode, type CategoryTreeResult } from '../../../utils/categoryTree';
import { CategorySidebar } from '../../CategorySidebar';
import { getDescendantIds } from './categoryTreeUtils';

export function CategoryDialog({ label, close, children }: {
  label: string; close: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => { dialog.close(); document.body.style.overflow = overflow; };
  }, []);
  return <dialog className="ct-dialog" ref={ref} aria-label={label}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => { if (event.target === event.currentTarget) close(); }}>
    <div>{children}</div>
  </dialog>;
}

export interface Transfer {
  mode: TransferMode;
  sources: CategoryNode[];
}

const labels = { delete: '카테고리 삭제', merge: '카테고리 병합', move: '글 일괄 이동' };

export function TransferDialog({ transfer, tree, managed, posts, busy, error, close, confirm }: {
  transfer: Transfer; tree: CategoryTreeResult; managed: Set<string>; posts: CategoryPost[];
  busy: boolean; error: string; close: () => void; confirm: (change: CategoryChange, targetId: string) => void;
}) {
  const { mode, sources } = transfer;
  const ids = sources.map(source => source.id);
  const excluded = new Set(ids);
  if (mode === 'merge') {
    for (const source of sources) for (const child of getDescendantIds(source)) excluded.add(child);
  }
  const options = flattenCategoryTree(tree.roots).filter(({ node }) => managed.has(node.id) && !excluded.has(node.id));
  const [targetId, setTargetId] = useState(mode === 'delete' ? options.find(({ node }) => node.name === DEFAULT_CATEGORY)?.node.id || '' : '');
  const target = options.find(({ node }) => node.id === targetId)?.node;
  const names = new Set(sources.map(item => normalizeCategoryKey(item.name)));
  const affected = posts.filter(post => names.has(normalizeCategoryKey(post.originalCategory)) || names.has(normalizeCategoryKey(post.category)));
  const children = sources.flatMap(item => item.children).filter(item => !ids.includes(item.id));
  const parent = mode === 'delete' || target?.name === DEFAULT_CATEGORY ? '최상위' : target?.name + ' 아래';
  return <CategoryDialog label={labels[mode]} close={close}>
    <div className="ct-detail">
      <h2>{labels[mode]}</h2>
      <p className="ct-source">{sources.map(item => item.name).join(', ')}</p>
      <label>이동할 카테고리
        <select className="ct-field" value={targetId} disabled={busy} onChange={event => setTargetId(event.target.value)}>
          <option value="">대상 선택</option>
          {options.map(({ node }) => <option key={node.id} value={node.id}>{getCategoryPathLabel(node, tree.nodesById)}</option>)}
        </select>
      </label>
      <p className="ct-help">영향받는 글 {affected.length}편 · 수정 초안이 있는 글 {affected.filter(post => post.hasEdit).length}편</p>
      <p>선택한 분류에 직접 속한 원문과 수정 초안만 옮깁니다. 하위 분류의 글은 그대로 유지됩니다.</p>
      {mode !== 'move' && <p>선택한 카테고리 {sources.length}개가 삭제됩니다. 글과 수정 이력은 보존되며 휴지통에 있는 글의 분류도 변경됩니다.</p>}
      {mode !== 'move' && !!children.length && target && <p>하위 카테고리 {children.length}개는 {parent}로 이동합니다.</p>}
      {mode === 'move' && <p>카테고리와 하위 구조는 그대로 남습니다.</p>}
      {!options.length && <p className="ct-error">이동 가능한 대상이 없습니다. 선택한 분류와 그 하위로 병합할 수 없습니다.</p>}
      {error && <p className="ct-error" role="alert">{error}</p>}
      <div className="ct-actions">
        <button className="ct-button" disabled={busy} onClick={close}>취소</button>
        <button className={`ct-button ${mode === 'delete' ? 'destructive' : 'primary'}`} disabled={busy || !target || (!affected.length && mode === 'move')}
          onClick={() => confirm(mode === 'delete' ? { action: 'delete', id: ids[0], targetId } :
            { action: mode, sourceIds: ids, targetId }, targetId)}>
          {busy ? '처리 중…' : mode === 'delete' ? '삭제하기' : mode === 'merge' ? '병합하기' : '이동하기'}
        </button>
      </div>
    </div>
  </CategoryDialog>;
}

export function CategoryPreview({ data, close }: { data: CategorySnapshot; close: () => void }) {
  const [category, setCategory] = useState<string | null>(null);
  const tree = buildCategoryTree({
    categories: data.categories,
    posts: data.posts.filter(post => post.published).map(post => ({ ...post, category: post.originalCategory }))
  });
  return <CategoryDialog label="공개 화면 미리보기" close={close}>
    <div className="ct-detail">
      <div className="ct-detail-head"><h2>공개 화면 미리보기</h2><button className="ct-link" onClick={close}>닫기</button></div>
      <p className="ct-muted">현재 공개된 글만 집계합니다.</p>
      <div className="ct-preview">
        <CategorySidebar compact categoryTree={tree} selectedCategory={category} onSelectCategory={setCategory} />
      </div>
      <a className="ct-link" href={category ? '/?category=' + encodeURIComponent(category) : '/'} target="_blank" rel="noreferrer">
        {category || '전체 글'} 공개 목록 열기
      </a>
    </div>
  </CategoryDialog>;
}
