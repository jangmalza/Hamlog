import { useState } from 'react';
import type { Editor } from '@tiptap/react';
import { Fragment } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, arrayMove } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { ChevronDown, ChevronUp, GripVertical } from 'lucide-react';

const names: Record<string, string> = {
  paragraph: '문단', heading: '제목', codeBlock: '코드', image: '이미지', horizontalRule: '구분선',
  blockquote: '인용', bulletList: '목록', orderedList: '번호 목록', table: '표', columns: '다단',
  mermaid: '다이어그램', youtube: '동영상', linkCard: '링크', imageGallery: '갤러리'
};

function Block({ id, position, text, count, move }: {
  id: string; position: number; text: string; count: number; move: (from: number, to: number) => void;
}) {
  const { setNodeRef, setActivatorNodeRef, transform, transition, attributes, listeners, isDragging } = useSortable({ id });
  return <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
    className={`relative flex items-center gap-1 border-b border-[color:var(--border)] bg-[var(--surface)] text-sm ${isDragging ? 'z-10 shadow-md' : ''}`}>
    <button ref={setActivatorNodeRef} {...attributes} {...listeners} className="grid size-11 shrink-0 touch-none cursor-grab place-items-center"
      aria-label={`${position + 1}번째 블록 이동`}><GripVertical size={17} /></button>
    <span className="min-w-0 flex-1 truncate">{text}</span>
    <button className="grid size-10 place-items-center disabled:opacity-25" disabled={!position} aria-label={`${position + 1}번째 블록 위로`}
      onClick={() => move(position, position - 1)}><ChevronUp size={17} /></button>
    <button className="grid size-10 place-items-center disabled:opacity-25" disabled={position === count - 1} aria-label={`${position + 1}번째 블록 아래로`}
      onClick={() => move(position, position + 1)}><ChevronDown size={17} /></button>
  </li>;
}

export default function BlockOrder({ editor, close }: { editor: Editor; close: () => void }) {
  const [original] = useState(() => editor.state.doc);
  const [order, setOrder] = useState(() => original.content.content.map((_, i) => String(i)));
  const [conflict, setConflict] = useState(false);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const move = (from: number, to: number) => setOrder(prev => arrayMove(prev, from, to));
  const apply = () => {
    if (editor.isDestroyed || editor.state.doc !== original) return setConflict(true);
    const content = Fragment.fromArray(order.map(id => original.child(Number(id))));
    editor.view.dispatch(closeHistory(editor.state.tr).replaceWith(0, original.content.size, content));
    close();
  };
  return <>
    <p className="tool-note">손잡이를 끌거나 화살표로 문단을 옮기세요. 목록과 표는 통째로 이동합니다.</p>
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={({ active, over }) => {
      if (over && active.id !== over.id) move(order.indexOf(String(active.id)), order.indexOf(String(over.id)));
    }}>
      <SortableContext items={order} strategy={verticalListSortingStrategy}>
        <ol>{order.map((id, position) => {
          const block = original.child(Number(id));
          const description = block.textContent || block.attrs.alt || block.attrs.url || block.attrs.src || '내용 없음';
          return <Block key={id} id={id} position={position} move={move} count={order.length}
            text={`${names[block.type.name] ?? block.type.name} · ${description}`} />;
        })}</ol>
      </SortableContext>
    </DndContext>
    {conflict && <p role="alert">본문이 변경되었습니다. 창을 닫고 다시 열어 주세요.</p>}
    <div className="tool-actions"><button className="tool-primary" onClick={apply}
      disabled={conflict || order.every((id, index) => Number(id) === index)}>순서 적용</button></div>
  </>;
}
