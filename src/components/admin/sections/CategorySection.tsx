import { useEffect, useMemo, useState } from 'react';
import { protectInput } from '../../../api/accessSession';
import type { CategoryChange, TransferMode } from '../../../api/categoryApi';
import type { Category } from '../../../types/category';
import { useCategoryManagement } from '../../../hooks/useCategoryManagement';
import { useMediaQuery } from '../../../hooks/useMediaQuery';
import { buildCategoryTree, type CategoryNode } from '../../../utils/categoryTree';
import { DEFAULT_CATEGORY, normalizeCategoryKey } from '../../../utils/category';
import CategoryDetailPanel, { type CategoryForm } from '../category/CategoryDetailPanel';
import CategoryTreePanel from '../category/CategoryTreePanel';
import { CategoryDialog, CategoryPreview, TransferDialog, type Transfer } from '../category/CategoryDialogs';
import '../category/categories.css';

interface Props {
  onCategories: (categories: Category[]) => void;
  onDirtyChange: (dirty: boolean) => void;
  onNotice: (message: string) => void;
  onPosts: (category: string, descendants: boolean) => void;
  onPost: (id: string) => void;
}

const edit = (node: Category) => ({ id: node.id, name: node.name, parentId: node.parentId || '' });

export default function CategorySection({ onCategories, onDirtyChange, onNotice, onPost, onPosts }: Props) {
  const { data, busy, error, setError, run } = useCategoryManagement(onCategories);
  const [form, setForm] = useState<CategoryForm>();
  const [sheet, setSheet] = useState(false);
  const [transfer, setTransfer] = useState<Transfer>();
  const [preview, setPreview] = useState(false);
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const mobile = useMediaQuery('(max-width: 959px)');
  const tree = useMemo(() => buildCategoryTree({ categories: data?.categories ?? [], posts: data?.posts }), [data]);
  const managed = new Set(data?.categories.map(item => item.id));
  const active = form === undefined ? tree.roots[0] : form.id ? tree.nodesById.get(form.id) : undefined;
  const current = form ?? edit(tree.roots[0]);
  const dirty = active ? active.name !== current.name || (active.parentId || '') !== current.parentId : !!current.name;
  const confirmLeave = () => !busy && (!dirty || window.confirm('저장하지 않은 카테고리 변경을 버릴까요?'));

  useEffect(() => {
    onDirtyChange(dirty);
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    const release = protectInput(() => false);
    return () => {
      window.removeEventListener('beforeunload', warn);
      release();
      onDirtyChange(false);
    };
  }, [dirty, onDirtyChange]);

  const open = (next: CategoryForm) => {
    if (next.id === active?.id && form) { setSheet(true); return; }
    if (!confirmLeave()) return;
    setError('');
    setForm(next);
    setSheet(true);
  };
  const cancel = () => {
    if (busy) return;
    setForm(active ? edit(active) : undefined);
    setSheet(false);
    setError('');
  };
  const close = () => { if (confirmLeave()) cancel(); };
  const refresh = async () => {
    if (!confirmLeave()) return;
    const fresh = await run();
    if (fresh) {
      const selected = fresh.categories.find(item => item.id === active?.id);
      setForm(selected && edit(selected));
      setSheet(false);
      onNotice('최신 카테고리를 불러왔습니다.');
    }
  };
  const save = async () => {
    const name = current.name.trim();
    if (!name) return;
    const parentId = current.parentId || null;
    const creating = !current.id || !managed.has(current.id);
    const result = await run(current.id && !creating
      ? { action: 'edit', id: current.id, name, parentId }
      : { action: 'create', name, parentId });
    if (!result) return;
    const saved = result.categories.find(item => normalizeCategoryKey(item.name) === normalizeCategoryKey(name));
    setForm(saved && edit(saved));
    setQuery('');
    setCollapsed(new Set());
    setSheet(false);
    onNotice(creating ? '카테고리를 추가했습니다.' : '변경사항을 저장했습니다.');
  };
  const startTransfer = (mode: TransferMode, sources: CategoryNode[]) => {
    if (!confirmLeave()) return;
    setError('');
    setForm(active && edit(active));
    setTransfer({ mode, sources });
  };
  const confirmTransfer = async (change: CategoryChange, targetId: string) => {
    const result = await run(change);
    if (!result) return;
    const target = result.categories.find(item => item.id === targetId);
    setForm(target && edit(target));
    setTransfer(undefined);
    setSheet(false);
    setCollapsed(new Set());
    setQuery('');
    onNotice(`${change.action === 'merge' ? '병합' : change.action === 'delete' ? '삭제' : '글 이동'} 완료 · 관련 글 ${result.reassignedCount ?? 0}편 반영`);
  };
  const showPosts = (node: CategoryNode) => {
    if (confirmLeave()) onPosts(node.name, node.children.length > 0);
  };
  const detail = data && <CategoryDetailPanel tree={tree} managed={managed} form={current} posts={data.posts}
    setForm={setForm} busy={busy} save={save} cancel={cancel} close={mobile ? close : undefined}
    addChild={() => open({ id: null, name: '', parentId: active?.id ?? '' })}
    onPosts={showPosts} onPost={id => { if (confirmLeave()) onPost(id); }} transfer={startTransfer}
    dirty={dirty} error={transfer ? '' : error} />;

  return <section className="ct-page" aria-labelledby="categories-heading">
    <div className="ct-head">
      <h1 id="categories-heading">카테고리 관리</h1>
      <button className="ct-link" disabled={busy} onClick={refresh}>새로고침</button>
      <button className="ct-button" disabled={busy || !data} onClick={() => setPreview(true)}>공개 미리보기</button>
      <button className="ct-button primary" disabled={busy || !data} onClick={() => open({ id: null, name: '', parentId: '' })}>새 카테고리</button>
    </div>
    {busy && <p role="status" className="sr-only">카테고리 처리 중</p>}
    {!data ? <p className="ct-empty" role="status">{error || '카테고리를 불러오는 중입니다.'}</p> : <>
      <dl className="ct-summary">
        <div><dt>전체</dt><dd>{tree.allNames.length}</dd></div>
        <div><dt>최상위</dt><dd>{tree.roots.length}</dd></div>
        <div><dt>미분류 글</dt><dd>{tree.nodesByKey.get(normalizeCategoryKey(DEFAULT_CATEGORY))?.directCount ?? 0}</dd></div>
        <div><dt>자동 감지</dt><dd>{tree.allNames.length - managed.size}</dd></div>
      </dl>
      {mobile && !sheet && !transfer && error && <p role="alert" className="ct-error">{error}</p>}
      <div className="ct-layout">
        <CategoryTreePanel key={data.version} tree={tree} managed={managed} selected={active?.id} busy={busy}
          query={query} onSearch={setQuery} collapsed={collapsed} onCollapse={setCollapsed}
          onSelect={node => open(edit(node))} onPosts={showPosts} onTransfer={startTransfer}
          onReorder={async (parentId, orderedIds) => {
            if (await run({ action: 'reorder', parentId, orderedIds })) onNotice('순서를 변경했습니다.');
          }} />
        {!mobile ? <aside aria-label="카테고리 상세">{detail}</aside> : sheet && !transfer &&
          <CategoryDialog label="카테고리 상세" close={close}>{detail}</CategoryDialog>}
      </div>
      {transfer && <TransferDialog transfer={transfer} tree={tree} managed={managed} posts={data.posts}
        busy={busy} error={error} close={() => { if (!busy) { setTransfer(undefined); setError(''); } }}
        confirm={confirmTransfer} />}
      {preview && <CategoryPreview data={data} close={() => setPreview(false)} />}
    </>}
  </section>;
}
