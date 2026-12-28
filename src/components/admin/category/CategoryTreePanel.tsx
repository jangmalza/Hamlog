import { useState } from 'react';
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronRight, GripVertical } from 'lucide-react';
import { DEFAULT_CATEGORY } from '../../../utils/category';
import { flattenCategoryTree, getCategoryPathLabel, type CategoryNode, type CategoryTreeResult } from '../../../utils/categoryTree';
import type { TransferMode } from '../../../api/categoryApi';

interface Props {
  tree: CategoryTreeResult;
  managed: Set<string>;
  selected?: string;
  busy: boolean;
  query: string;
  collapsed: Set<string>;
  onCollapse: (next: Set<string>) => void;
  onSearch: (value: string) => void;
  onSelect: (node: CategoryNode) => void;
  onPosts: (node: CategoryNode) => void;
  onTransfer: (mode: TransferMode, nodes: CategoryNode[]) => void;
  onReorder: (parentId: string | null, ids: string[]) => void;
}

interface RowProps extends Props {
  node: CategoryNode;
  depth: number;
  selectable: boolean;
  checked: boolean;
  toggle: () => void;
}

function TreeRow({ node, depth, tree, selected, managed, busy, query, collapsed, onCollapse, onSelect, onPosts,
  selectable, checked, toggle }: RowProps) {
  const search = Boolean(query.trim());
  const automatic = !managed.has(node.id);
  const canSort = !automatic && !selectable && !search && !busy && node.name !== DEFAULT_CATEGORY;
  const { setNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({
    id: node.id, disabled: !canSort
  });
  const expanded = !collapsed.has(node.id);
  const isBranch = node.children.length > 0;
  return (
    <li ref={setNodeRef} className="ct-row" data-selected={selectable ? checked : selected === node.id}
      style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}>
      <div className="ct-name">
        {selectable ? (
          <label className="ct-handle">
            <input type="checkbox" aria-label={node.name + ' 선택'} checked={checked} disabled={automatic || busy} onChange={toggle} />
          </label>
        ) : canSort ? (
          <button type="button" {...attributes} {...listeners} aria-label={node.name + ' 순서 이동'} className="ct-handle ct-drag">
            <GripVertical size={16} aria-hidden />
          </button>
        ) : <span className="ct-handle" />}
        {!search && <span style={{ width: Math.min(depth, 4) * 14 }} />}
        {isBranch && !search ? (
          <button className="ct-expand" aria-label={node.name + (expanded ? ' 접기' : ' 펼치기')} aria-expanded={expanded}
            onClick={() => {
              const next = new Set(collapsed);
              if (expanded) next.add(node.id);
              else next.delete(node.id);
              onCollapse(next);
            }}><ChevronRight size={15} aria-hidden /></button>
        ) : <span className="ct-indent" />}
        <button type="button" disabled={busy || (selectable && automatic)} aria-pressed={selectable ? checked : selected === node.id}
          onClick={() => selectable ? toggle() : onSelect(node)} className="ct-name-button">
          <span>{node.name}</span>
          {node.name === DEFAULT_CATEGORY && <small>기본</small>}
          {automatic && <small>자동 감지</small>}
          {search && depth > 0 && <small className="ct-path">{getCategoryPathLabel(node, tree.nodesById)}</small>}
        </button>
      </div>
      <button type="button" className="ct-count" aria-label={node.name + ' 관련 글 ' + node.count + '개 보기'}
        disabled={busy} onClick={() => onPosts(node)}>{node.count}</button>
      <span className="ct-children">{node.children.length}</span>
    </li>
  );
}

export default function CategoryTreePanel(props: Props) {
  const { tree, query, onSearch, onReorder, managed, onCollapse, collapsed, busy, onTransfer } = props;
  const [bulk, setBulk] = useState(false);
  const [checked, setChecked] = useState(new Set<string>());
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const all = flattenCategoryTree(tree.roots);
  const targets = all.filter(({ node }) => checked.has(node.id)).map(({ node }) => node);
  const term = query.trim().toLowerCase();
  const hidden = new Set<string>();
  const visible = all.filter(({ node }) => {
    if (term) return getCategoryPathLabel(node, tree.nodesById).toLowerCase().includes(term);
    if (node.parentId && (collapsed.has(node.parentId) || hidden.has(node.parentId))) {
      hidden.add(node.id);
      return false;
    }
    return true;
  });
  const branches = all.filter(({ node }) => node.children.length).map(({ node }) => node.id);
  return (
    <div className="ct-tree">
      <div className="ct-controls">
        <input type="search" className="ct-field" aria-label="카테고리 검색" placeholder="이름 또는 경로 검색"
          value={query} onChange={event => onSearch(event.target.value)} />
        <button className="ct-button" aria-pressed={bulk} disabled={busy}
          onClick={() => { setBulk(!bulk); setChecked(new Set()); }}>{bulk ? '선택 취소' : '일괄 작업'}</button>
      </div>
      {bulk && (
        <div className="ct-actions">
          <strong>{targets.length}개 선택</strong>
          <button className="ct-button" disabled={busy || !targets.length} onClick={() => onTransfer('move', targets)}>선택 글 이동</button>
          <button className="ct-button" disabled={busy || !targets.length || targets.some(item => item.name === DEFAULT_CATEGORY)}
            onClick={() => onTransfer('merge', targets)}>선택 병합</button>
        </div>
      )}
      <div className="ct-columns">
        <div>
          <strong>카테고리{term && ` (${visible.length})`}</strong>
          {branches.length > 0 && !term && <>
            <button onClick={() => onCollapse(new Set())}>모두 펼치기</button>
            <button onClick={() => onCollapse(new Set(branches))}>모두 접기</button>
          </>}
        </div>
        <span>글</span><span>하위</span>
      </div>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
        if (busy || !over || active.id === over.id || bulk || term) return;
        const from = tree.nodesById.get(String(active.id));
        const to = tree.nodesById.get(String(over.id));
        if (!from || !to || from.parentId !== to.parentId) return;
        const siblings = from.parentId ? tree.nodesById.get(from.parentId)!.children : tree.roots;
        const ids = siblings.map(item => item.id).filter(id => managed.has(id));
        if (ids.includes(from.id) && ids.includes(to.id)) {
          onReorder(from.parentId, arrayMove(ids, ids.indexOf(from.id), ids.indexOf(to.id)));
        }
      }}>
        <SortableContext items={visible.map(({ node }) => node.id)} strategy={verticalListSortingStrategy}>
          <ul aria-label="카테고리 목록">
            {visible.map(({ node, depth }) => (
              <TreeRow key={node.id} {...props} node={node} depth={depth} selectable={bulk} checked={checked.has(node.id)}
                toggle={() => {
                  const next = new Set(checked);
                  if (next.has(node.id)) next.delete(node.id);
                  else next.add(node.id);
                  setChecked(next);
                }} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
      {!visible.length && <p className="ct-empty">검색된 카테고리가 없습니다.</p>}
      <p className="ct-help">{bulk ? '선택한 분류의 직속 글을 옮기거나 분류를 합칠 수 있습니다.' :
        '글 수에는 하위 분류가 포함됩니다. 글 수를 누르면 해당 목록을 엽니다.'}</p>
    </div>
  );
}
