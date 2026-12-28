import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertCircle, Check, X } from 'lucide-react';
import {
  actionNames, applyAction, loadManagedPost, type Action, type ManagementPage, type SelectedPost
} from '../../../api/managementApi';
import type { Post } from '../../../types/blog';
import { sectionsToHtml } from '../../../utils/postContent';
import PostArticleHeader from '../../PostArticleHeader';

const PostContent = lazy(() => import('../../PostContent'));

export function Modal({ title, wide, busy, close, children }: {
  title: string; wide?: boolean; busy?: boolean; close: () => void; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current!;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    node.showModal();
    return () => { node.close(); document.body.style.overflow = overflow; };
  }, []);
  return <dialog ref={ref} aria-modal="true" role="dialog" aria-labelledby="management-modal-title"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}
    className={`m-auto max-h-[90dvh] w-[94vw] rounded-xl border border-[color:var(--border)] bg-[var(--surface)] text-sm text-[var(--text)] shadow-xl backdrop:bg-black/30 ${wide ? 'max-w-4xl' : 'max-w-lg'}`}>
    <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[color:var(--border)] bg-[var(--surface)] px-5 py-3">
      <h2 id="management-modal-title" className="text-lg font-semibold">{title}</h2>
      <button type="button" aria-label="닫기" disabled={busy} onClick={close} className="pm-icon"><X size={18} /></button>
    </div>
    <div className="space-y-5 p-5 sm:p-6">{children}</div>
  </dialog>;
}

export function Preview({ target, close }: { target: SelectedPost; close: () => void }) {
  const [post, setPost] = useState<Post>();
  const [editing, setEditing] = useState(target.hasEdit);
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    loadManagedPost(target, controller.signal).then(setPost).catch(reason => {
      if (!controller.signal.aborted) setError(reason.message);
    });
    return () => controller.abort();
  }, [target]);
  const shown = editing ? post?.editDraft : post;
  return <Modal wide title="미리보기" close={close}>
    {error && <p role="alert">{error}</p>}
    {!error && !post && <p role="status">본문을 불러오는 중입니다.</p>}
    {post?.editDraft && <div className="flex gap-2">
      <button className="pm-button" aria-pressed={editing} onClick={() => setEditing(true)}>수정 초안</button>
      <button className="pm-button" aria-pressed={!editing} onClick={() => setEditing(false)}>기존 버전</button>
    </div>}
    {shown && <article className="public-site space-y-6 [overflow-wrap:anywhere]">
      <PostArticleHeader post={shown} readOnly />
      <Suspense fallback={<p>본문 표시 중…</p>}><PostContent contentHtml={shown.contentHtml || sectionsToHtml(shown.sections ?? [])} /></Suspense>
    </article>}
  </Modal>;
}

export interface PendingAction {
  action: Action;
  targets: SelectedPost[];
  originalTitle?: string;
}

type Report = { done: string[]; failures: { title: string; reason: string }[]; copyId?: string };
export function ActionDialog({ request, data, close, onComplete, onEdit }: {
  request: PendingAction; data: ManagementPage; close: () => void;
  onComplete: (ids: string[]) => void; onEdit: (id: string) => void;
}) {
  const { action, targets, originalTitle } = request;
  const [value, setValue] = useState(action === 'duplicate' ? (targets[0].hasEdit ? 'editing' : 'original') : '');
  const [progress, setProgress] = useState<number | null>(null);
  const [report, setReport] = useState<Report>();
  const lock = useRef(false);
  const busy = progress !== null;
  const eligible = targets.filter(item => !item.hasEdit || action === 'trash' || action === 'duplicate');
  const tags = action === 'addTags' || action === 'removeTags';
  const valid = eligible.length > 0 && (!tags || Boolean(value.replace(/[,#\s]/g, ''))) && (action !== 'category' || value);
  const run = async () => {
    if (lock.current || !valid) return;
    lock.current = true;
    const result: Report = { done: [], failures: [] };
    setProgress(0);
    for (const target of eligible) {
      try {
        const saved = await applyAction(target, action, value);
        if (action === 'duplicate' && saved) result.copyId = saved.id;
        result.done.push(target.id);
      } catch (reason) {
        result.failures.push({ title: target.title, reason: reason instanceof Error ? reason.message : '변경에 실패했습니다.' });
      }
      setProgress(result.done.length + result.failures.length);
    }
    setReport(result);
    setProgress(null);
    onComplete(result.done);
  };
  return <Modal title={actionNames[action]} close={close} busy={busy}>
    {report ? <>
      <p role="status" className="flex flex-wrap items-center gap-2 font-semibold">
        {report.failures.length ? <AlertCircle size={18} /> : <Check size={18} className="text-[var(--accent)]" />}
        {action === 'duplicate' && report.copyId ? '비공개 초안으로 복제했습니다.' : `성공 ${report.done.length}개 · 실패 ${report.failures.length}개`}
        {targets.length > eligible.length && ` · 제외 ${targets.length - eligible.length}개`}
      </p>
      {report.failures.length > 0 && <p className="text-[var(--text-muted)]">실패한 글은 최신 내용을 확인한 뒤 다시 선택하세요.</p>}
      {report.failures.map(({ title, reason }, index) => <p key={index} className="break-words text-[var(--danger)]"><strong>{title}</strong> · {reason}</p>)}
      <div className="pm-actions">
        {report.copyId && <button className="pm-button" onClick={() => onEdit(report.copyId!)}>복사본 편집</button>}
        <button className="pm-primary" onClick={close}>확인</button>
      </div>
    </> : <>
      <div>
        <p className="font-semibold">{eligible.length}개 글에 적용</p>
        <ul className="mt-2 max-h-36 list-inside list-disc overflow-auto break-words text-[var(--text-muted)]">
          {eligible.map(target => <li key={target.id}>{target.title}</li>)}
        </ul>
        {targets.length > eligible.length && <p className="mt-2 text-[var(--danger)]">수정 초안이 있는 글 {targets.length - eligible.length}개는 제외됩니다. 먼저 초안을 반영하거나 폐기하세요.</p>}
      </div>
      {action === 'duplicate' && (targets[0].hasEdit ? <fieldset disabled={busy} className="space-y-3">
        <legend className="font-semibold">비공개 초안으로 복제할 버전</legend>
        {[['editing', '수정 초안', targets[0].title], ['original', '기존 버전', originalTitle]].map(([key, label, title]) =>
          <label key={key} className="block break-words"><input type="radio" name="source" checked={value === key} onChange={() => setValue(key ?? 'original')} /> {label} · {title}</label>)}
      </fieldset> : <p>새 주소로 비공개 초안을 만듭니다.</p>)}
      {action === 'category' && <select className="pm-field w-full" aria-label="이동할 카테고리" disabled={busy} value={value} onChange={e => setValue(e.target.value)}>
        <option value="">이동할 카테고리 선택</option>
        {data.categories.map(item => <option key={item}>{item}</option>)}
      </select>}
      {(tags || action === 'series') && <label className="block">
        {tags ? '태그를 쉼표로 구분해 입력하세요.' : '시리즈 이름을 선택하거나 입력하세요. 비우면 시리즈에서 제외하며, 변경 시 순서 번호가 초기화됩니다.'}
        <input className="pm-field mt-2 w-full" list="pm-edit-values" disabled={busy} value={value} onChange={e => setValue(e.target.value)} />
        <datalist id="pm-edit-values">{(tags ? data.tags : data.series).map(item => <option key={item} value={item} />)}</datalist>
      </label>}
      {action === 'private' && <p>공개 중인 글은 숨겨지고 발행 예약은 취소됩니다.</p>}
      {action === 'publish' && <p>현재 저장본을 오늘 날짜로 즉시 공개하고 발행 예약을 해제합니다.</p>}
      {action === 'trash' && <p>공개 화면에서 글이 사라집니다. 휴지통에서 기존 버전이나 수정 초안을 비공개로 복원할 수 있습니다.</p>}
      <div className="pm-actions">
        <button className="pm-button" disabled={busy} onClick={close}>취소</button>
        <button className="pm-primary" disabled={busy || !valid} onClick={() => void run()}>
          {busy ? `${progress} / ${eligible.length} 처리 중` : actionNames[action]}
        </button>
      </div>
    </>}
  </Modal>;
}
