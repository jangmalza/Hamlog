import { useEffect, useRef, useState } from 'react';
import { Copy } from 'lucide-react';
import { usePostStore } from '../../../store/postStore';
import type { Post } from '../../../types/blog';
import { formatSiteDate } from '../../../utils/siteTime';
import SidebarPostListItem from './SidebarPostListItem';

interface Props {
  posts: Post[];
  categories: string[];
  activeId: string | null;
  editorDirty: boolean;
  now: number;
  onSelect: (post: Post) => void;
  disabled: boolean;
}

const actionClass = 'min-h-9 rounded-md border border-[color:var(--border)] px-2 text-xs hover:border-[color:var(--accent)] disabled:opacity-50';

export default function SidebarActions({ posts, categories, activeId, editorDirty, now, onSelect, disabled }: Props) {
  const [selection, setSelection] = useState<Post[] | null>(null);
  const [category, setCategory] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const update = usePostStore(state => state.updatePost);
  const add = usePostStore(state => state.addPost);
  const blocked = (post: Post) => Boolean(post.editDraft) || (editorDirty && activeId === post.id);
  const selected = (selection ?? []).filter(item => !blocked(item) && posts.some(post => post.id === item.id));

  const changeSelected = async (move: boolean) => {
    if (lock.current || !selected.length || (move && !category)) return;
    const action = move ? '“' + category + '” 카테고리로 이동' : '비공개 초안으로 변경하고 발행 예약을 취소';
    if (!window.confirm(`선택한 글 ${selected.length}개를 ${action}할까요?\n\n${selected.map(post => post.title).join('\n')}`)) return;
    lock.current = true;
    setBusy(true);
    let done = 0;
    try {
      for (const post of selected) {
        await update(post.id, {
          expectedUpdatedAt: post.updatedAt ?? '',
          ...(move ? { category } : { status: 'draft', scheduledAt: '' })
        });
        done++;
      }
      setNotice(`글 ${done}개를 변경했습니다.`);
    } catch (reason) {
      setNotice(`${done}개 완료 후 중단했습니다. ${reason instanceof Error ? reason.message : '목록을 새로고침해 주세요.'}`);
    } finally {
      setSelection(null);
      setBusy(false);
      lock.current = false;
    }
  };

  const duplicate = async (post: Post) => {
    if (lock.current || !window.confirm('서버에 저장된 “' + post.title + '” 글을 비공개 초안으로 복제할까요?')) return;
    lock.current = true;
    setBusy(true);
    setNotice('');
    try {
      const copy = await add({
        title: post.title + ' (복사본)', slug: post.slug + '-copy-' + Date.now(),
        status: 'draft', publishedAt: formatSiteDate(), tags: post.tags, category: post.category,
        contentHtml: post.contentHtml, contentJson: post.contentJson, sections: post.sections,
        cover: post.cover, summary: post.summary, series: post.series
      });
      setNotice('복사본을 초안에 저장했습니다.');
      if (mounted.current && !editorDirty) onSelect(copy);
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : '복제에 실패했습니다.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };

  return <>
    {notice && <p role="status" className="text-xs leading-5">{notice}</p>}
    {(posts.length > 0 || selection) && <div className="flex flex-wrap items-center gap-2 text-xs">
      <button type="button" className={actionClass} disabled={disabled || busy} onClick={() => {
        setNotice('');
        setSelection(selection ? null : []);
      }}>{selection ? '선택 취소' : '여러 글 선택'}</button>
      {selection && <>
        <button type="button" className={actionClass} disabled={disabled || busy}
          onClick={() => setSelection(posts.filter(post => !blocked(post)))}>이 페이지 전체</button>
        <span>{selected.length}개 선택</span>
        {posts.some(blocked) && <p className="w-full">수정 초안이 있거나 저장하지 않은 글은 선택에서 제외됩니다.</p>}
        <select aria-label="이동할 카테고리" className="min-h-9 w-full rounded-md border border-[color:var(--border)] bg-[var(--surface)] px-2"
          value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">이동할 카테고리</option>
          {categories.map(name => <option key={name}>{name}</option>)}
        </select>
        <button type="button" className={actionClass} disabled={!selected.length || disabled || busy || !category} onClick={() => void changeSelected(true)}>카테고리 이동</button>
        <button type="button" className={actionClass} disabled={!selected.length || disabled || busy} onClick={() => void changeSelected(false)}>비공개 전환</button>
      </>}
    </div>}
    <div className="divide-y divide-[color:var(--border)]">
      {posts.map(post => <div key={post.id} className="flex items-center gap-1">
        {selection && <input type="checkbox" aria-label={post.title + ' 선택'} className="size-4 shrink-0"
          checked={selected.some(item => item.id === post.id)} disabled={disabled || busy || blocked(post)}
          onChange={e => setSelection(e.target.checked ? [...selected, post] : selected.filter(item => item.id !== post.id))} />}
        <SidebarPostListItem post={post} selected={activeId === post.id} now={now} onSelect={onSelect} />
        {!selection && <button type="button" aria-label={post.title + ' 복제'} title="비공개 초안으로 복제"
          className="grid size-9 shrink-0 place-items-center text-[var(--text-muted)] hover:text-[var(--accent)]"
          disabled={disabled || busy} onClick={() => void duplicate(post)}><Copy size={15} /></button>}
      </div>)}
    </div>
  </>;
}
