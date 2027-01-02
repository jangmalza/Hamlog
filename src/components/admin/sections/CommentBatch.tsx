import { useLayoutEffect, useRef } from 'react';
import type { ModeratedComment } from '../../../types/comment';
import type { CommentOutcome } from './commentActions';

interface BatchProps {
  total: number;
  selected: ModeratedComment[];
  disabled: boolean;
  processing: boolean;
  selectAll: (checked: boolean) => void;
  apply: (hidden: boolean) => void;
}

export function CommentBatch({ total, selected, disabled, processing, selectAll, apply }: BatchProps) {
  const check = useRef<HTMLInputElement>(null);
  const count = selected.length;
  useLayoutEffect(() => {
    check.current!.indeterminate = count > 0 && count < total;
  }, [total, count]);

  return <div className="cm-batch" data-active={count > 0} role="group" aria-label="댓글 일괄 관리">
    <label className="cm-check">
      <input type="checkbox" ref={check} aria-label="현재 페이지 전체 선택"
        checked={count === total} onChange={event => selectAll(event.target.checked)} disabled={disabled} />
      <span aria-live="polite">{processing ? '처리 중…' : count ? count + '개 선택' : '현재 페이지 전체 선택'}</span>
    </label>
    {count > 0 && <div className="cm-batch-actions">
      <button type="button" aria-label="선택 숨기기"
        disabled={disabled || selected.every(row => row.moderation.hidden)}
        onClick={() => apply(true)}><span className="cm-wide">선택 </span>숨기기</button>
      <button type="button" aria-label="선택 숨김 해제"
        disabled={disabled || selected.every(row => !row.moderation.hidden)}
        onClick={() => apply(false)}><span className="cm-wide">선택 </span>숨김 해제</button>
      <button type="button" disabled={disabled} onClick={() => selectAll(false)}>선택 해제</button>
    </div>}
  </div>;
}

interface FeedbackProps {
  outcome: CommentOutcome;
  disabled: boolean;
  dismiss: () => void;
  undo: () => void;
}

export function CommentFeedback({ outcome, disabled, dismiss, undo }: FeedbackProps) {
  const { failures, message } = outcome;
  return <div className="cm-notice">
    <div className="cm-result">
      <p role="status">{message}</p>
      {outcome.undo && <button type="button" disabled={disabled} onClick={undo}>실행 취소</button>}
      {(outcome.undo || !!failures?.length) &&
        <button type="button" aria-label="처리 결과 닫기" onClick={dismiss}>닫기</button>}
    </div>
    {!!failures?.length && <ul aria-label="처리하지 못한 댓글" className="cm-failures" tabIndex={0}>
      {failures.map(item => <li key={item.id}><strong>{item.label}</strong><p>{item.message}</p></li>)}
    </ul>}
  </div>;
}
