import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { categoryScope, orderPosts, type PostOrder } from '../../../../server/utils/postOrder.js';
import { fetchPostOrder, savePostOrder, type OrderSnapshot } from '../../../api/postOrderApi';
import { protectInput } from '../../../api/accessSession';
import { usePostStore } from '../../../store/postStore';
import { buildCategoryTree, collectCategoryNames, flattenCategoryTree, getCategoryPathLabel } from '../../../utils/categoryTree';
import { DEFAULT_CATEGORY, normalizeCategoryKey } from '../../../utils/category';
import { buildImageVariantUrl } from '../../../utils/imageUrl';
import { Modal } from './ManagementDialogs';
import { homeTitle } from '../../../utils/homeTitle';
import { OrderRow } from './OrderRow';
import './postOrder.css';

type Tab = 'home' | 'category' | 'featured';
// An undo step can restore the saved order (undefined) or reset it to chronological (null).
type History = Record<string, (PostOrder | null | undefined)[]>;
const hasChanges = (steps?: History[string]) => steps?.at(-1) !== undefined;
const tabs = [['home', '전체 글'], ['category', '카테고리별'], ['featured', '추천글']] as const;

export default function PostOrderEditor({ onBack, onDirtyChange }: {
  onBack: () => void; onDirtyChange: (value: boolean) => void;
}) {
  const [data, setData] = useState<OrderSnapshot>();
  const [tab, setTab] = useState<Tab>('home');
  const [categoryId, setCategoryId] = useState('');
  const [histories, setHistories] = useState<History>({});
  const [dialog, setDialog] = useState<'preview' | 'reset'>();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const dirty = Object.values(histories).some(hasChanges);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  const load = useCallback(async (signal?: AbortSignal) => {
    setBusy(true);
    setError('');
    try {
      const snapshot = await fetchPostOrder(signal);
      if (signal?.aborted) return;
      setData(snapshot);
      setHistories({});
      setNotice('');
    } catch (reason) {
      if (!signal?.aborted) setError(reason instanceof Error ? reason.message : '글을 불러오지 못했습니다.');
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);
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

  const tree = useMemo(() => buildCategoryTree({ categories: data?.categories || [], posts: data?.posts }), [data]);
  const options = useMemo(() => {
    const managed = new Set(data?.categories.map(item => item.id));
    return flattenCategoryTree(tree.roots).map(({ node }) => node).filter(node => managed.has(node.id));
  }, [data, tree]);
  const category = options.find(node => node.id === categoryId) || options.find(node => node.count) || options[0];
  const scope = tab === 'category' ? categoryScope(category?.id ?? '') : tab;
  const scopeTitle = tab === 'category' ? category?.name : tab === 'home' ? '전체 글' : '추천글';
  const history = histories[scope] || [];
  const saved = data?.orders[scope];
  const changed = hasChanges(history);
  const order = changed ? history.at(-1) : saved;
  const pinned = order?.pinned ?? 0;
  const featured = useMemo(() => data?.posts.filter(post => post.featured) ?? [], [data]);
  const items = useMemo(() => {
    if (!data) return [];
    if (tab === 'home') return data.posts;
    if (tab === 'featured') return featured;
    if (!category) return [];
    const names = new Set(collectCategoryNames(category).map(normalizeCategoryKey));
    return data.posts.filter(post => names.has(normalizeCategoryKey(post.category || DEFAULT_CATEGORY)));
  }, [data, tab, category, featured]);
  const rows = useMemo(() => orderPosts(items, order ?? undefined), [items, order]);
  const ids = rows.map(post => post.id);

  const change = (next: PostOrder | null) => {
    if (busy) return;
    setNotice('');
    const steps = history.slice(-49);
    const matches = (next?.pinned ?? 0) === (saved?.pinned ?? 0) &&
      (next ? orderPosts(items, saved).every((post, i) => next.ids[i] === post.id) : !saved);
    setHistories({ ...histories, [scope]: [...steps, matches ? undefined : next] });
  };
  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || to >= rows.length) return;
    if ((from < pinned) !== (to < pinned)) {
      setNotice('고정 글과 일반 글은 각 그룹 안에서 순서를 바꿀 수 있습니다.');
      return;
    }
    change({ ids: arrayMove(ids, from, to), pinned });
  };
  const toggle = (index: number) => {
    const unpin = index < pinned;
    change({ ids: arrayMove(ids, index, unpin ? pinned - 1 : pinned), pinned: pinned + (unpin ? -1 : 1) });
    setNotice(unpin ? '상단 고정을 해제했습니다.' : '목록 상단에 고정했습니다.');
  };
  const undo = () => {
    setNotice('');
    setHistories({ ...histories, [scope]: history.slice(0, -1) });
  };
  const save = async () => {
    if (!data || !changed || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const next = await savePostOrder(scope, order ?? null, data.version);
      setData(next);
      setHistories(current => ({ ...current, [scope]: [] }));
      usePostStore.getState().invalidateEditorIndex(next.orders);
      setNotice(`${scopeTitle} 순서를 저장했습니다.`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '순서를 저장하지 못했습니다.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return (
    <section className="po-page" aria-labelledby="po-heading">
      <div className="po-heading">
        <h1 id="po-heading">글 순서 편집</h1>
        <button className="po-back" onClick={onBack}>글 목록</button>
        <div className="po-actions">
          <button className="po-btn" disabled={!rows.length || busy} onClick={() => setDialog('preview')}>미리보기</button>
          <button className="po-btn po-primary" disabled={!changed || busy} onClick={save}>
            {busy && data ? '저장 중…' : '변경 저장'}
          </button>
        </div>
      </div>
      <nav className="po-tabs" aria-label="순서 편집 대상">
        {tabs.map(([id, label]) => {
          const count = id === 'home' ? data?.posts.length : id === 'featured' ? featured.length : undefined;
          const pending = id === 'category'
            ? Object.keys(histories).some(k => k.startsWith('category:') && hasChanges(histories[k]))
            : hasChanges(histories[id]);
          return <button key={id} disabled={busy} aria-pressed={tab === id} onClick={() => { setTab(id); setNotice(''); }}>
            {label}{count !== undefined && <small>{count}</small>}{pending && <span aria-label="저장 전" className="po-dot" />}
          </button>;
        })}
      </nav>
      {error && <div role="alert" className="po-error">{error}
        <button disabled={busy} onClick={() => {
          if (!dirty || window.confirm('저장하지 않은 순서 변경을 모두 버리고 새로고침할까요?')) void load();
        }}>새로고침</button>
      </div>}
      {!data ? !error && <p className="po-empty">글을 불러오는 중입니다.</p> : <>
        <div className="po-tools">
          {tab === 'category' ? <label className="po-scope">
            <select aria-label="카테고리 선택" disabled={busy} value={category?.id || ''}
              onChange={event => { setCategoryId(event.target.value); setNotice(''); }}>
              {options.map(node => <option key={node.id} value={node.id}>
                {getCategoryPathLabel(node, tree.nodesById)} ({node.count}){hasChanges(histories[categoryScope(node.id)]) ? ' · 저장 전' : ''}
              </option>)}
            </select>
            <span>하위 분류의 글도 포함합니다. 선택한 목록의 순서만 바뀝니다.</span>
          </label> : <span className="po-how">
            {tab === 'featured' ? '추천글은 지정한 순서대로 최대 3편까지 표시됩니다.' : '왼쪽 손잡이를 끌거나 순번을 눌러 글을 이동하세요.'}
          </span>}
          <div className="po-command">
            <button disabled={!history.length || busy} onClick={undo}>되돌리기</button>
            <button disabled={!order || busy} onClick={() => setDialog('reset')}>최신순으로 초기화</button>
          </div>
        </div>
        <div className="po-columns" aria-hidden="true">
          <span>순번</span><span>글 제목</span><span className="po-category">카테고리</span>
          <span className="po-date">발행일</span><span>상단 고정</span>
        </div>
        <DndContext sensors={sensors}
          modifiers={[({ transform }) => ({ ...transform, x: 0 })]}
          collisionDetection={args => closestCenter({
            ...args,
            droppableContainers: args.droppableContainers.filter(row =>
              row.data.current?.fixed === args.active.data.current?.fixed)
          })}
          onDragEnd={({ active, over }) => {
            if (over) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)));
          }}>
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <ol className="po-list">
              {rows.map((post, index) => <OrderRow key={post.id} post={post} index={index}
                count={rows.length} pinned={pinned} busy={busy} move={move} toggle={toggle} />)}
            </ol>
          </SortableContext>
        </DndContext>
        {!rows.length && <div className="po-empty">
          {tab === 'featured' ? '추천글이 없습니다. 글 편집의 발행 설정에서 고급 설정을 열어 추천글을 지정하세요.'
            : '이 목록에 공개된 글이 없습니다.'}
        </div>}
        <div className="po-legend">
          <p>{tab === 'featured' ? '인기글의 조회수 순위는 그대로 유지됩니다.'
            : tab === 'category' ? '선택한 카테고리의 글 순서만 바뀝니다.' : '글 순서가 바뀌어도 발행일과 수정일은 유지됩니다.'}</p>
          <strong>상단 고정 {pinned}편 · {changed ? '저장 전' : '변경사항 없음'}</strong>
          <span className="po-toast" role="status">{notice}</span>
        </div>
      </>}
      {dialog === 'reset' && <Modal title="최신순으로 초기화" close={() => setDialog(undefined)}>
        <p className="my-5">{scopeTitle} 목록의 고정을 모두 풀고 최근에 발행한 글부터 정렬합니다. 변경 저장을 눌러야 반영됩니다.</p>
        <button className="po-btn po-primary" onClick={() => { change(null); setDialog(undefined); }}>초기화</button>
      </Modal>}
      {dialog === 'preview' && <Modal title={scopeTitle + ' 미리보기'} wide close={() => setDialog(undefined)}>
        {rows.slice(0, tab === 'featured' ? 3 : rows.length).map((post, i) => <article key={post.id} className="po-preview">
          {post.cover && <img src={buildImageVariantUrl(post.cover, { width: 160, height: 96 })} alt="" />}
          <div>{i < pinned && <small>상단 고정</small>}<h3>{homeTitle(post)}</h3><p>{post.summary}</p></div>
        </article>)}
      </Modal>}
    </section>
  );
}
