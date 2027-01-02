import { useLayoutEffect, useRef, useState } from 'react';
import type { ModeratedComment } from '../../../types/comment';
import { visibilityLabels } from './useCommentList';

const postStatusLabels = {
  draft: '비공개 초안', scheduled: '예약 글', published: '발행 글', trashed: '휴지통', missing: '원문 없음'
};

function CommentText({ content }: { content: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const node = ref.current!;
    if (expanded) return;
    const measure = () => setOverflows(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [content, expanded]);
  return <>
    <p ref={ref} className={expanded ? 'cm-text' : 'cm-text cm-clamp'}>{content}</p>
    {(overflows || expanded) && <button type="button" className="cm-more" aria-expanded={expanded}
      onClick={() => setExpanded(value => !value)}>{expanded ? '접기' : '펼쳐보기'}</button>}
  </>;
}

interface Props {
  comment: ModeratedComment;
  time: Intl.DateTimeFormat;
  disabled: boolean;
  processing?: 'delete' | 'toggle';
  confirming: boolean;
  focused: boolean;
  confirm: (open: boolean) => void;
  act: (remove: boolean) => void;
}

export default function CommentRow({ comment, time, disabled, processing, confirming, focused, confirm, act }: Props) {
  const { id, moderation, post, author, content, createdAt } = comment;
  const trigger = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const status = moderation.hidden ? 'hidden' : post.status === 'trashed' ? 'trashed' : post.publicVisible ? 'public' : 'private';
  const link = post.publicVisible && post.slug ? '/posts/' + encodeURIComponent(post.slug) : '';
  const title = post.title || '제목 없는 글';
  const label = 'cm-author-' + id;
  const timestamp = Date.parse(createdAt);

  useLayoutEffect(() => {
    if (confirming) cancel.current?.focus();
  }, [confirming]);

  const close = () => {
    confirm(false);
    trigger.current?.focus({ preventScroll: true });
  };

  return <li className="cm-row" id={'cm-row-' + id} tabIndex={-1} data-highlight={focused}
    aria-labelledby={label} data-testid={'moderation-comment-' + id}>
    <span className="cm-state" data-state={status}>{visibilityLabels[status]}</span>
    <div className="cm-body">
      <div className="cm-byline">
        <h3 id={label}>{author}</h3>
        <time dateTime={createdAt}>{Number.isFinite(timestamp) ? time.format(timestamp) : '작성일 미상'}</time>
      </div>
      <CommentText content={content} />
      <div className="cm-source">
        {!post.publicVisible && status !== 'trashed' && <span>{postStatusLabels[post.status]}</span>}
        {link ? <a href={link} target="_blank" rel="noopener noreferrer" title="원문 새 탭에서 열기">{title}</a>
          : <span>{title}</span>}
        {link && status === 'public' &&
          <a href={link + '#comment-' + encodeURIComponent(id)} target="_blank" rel="noopener noreferrer"
            className="cm-jump" aria-describedby={label} title="원문 댓글 위치를 새 탭에서 열기">댓글 보기</a>}
      </div>
    </div>
    <div className="cm-actions">
      <button type="button" className="cm-toggle" disabled={disabled} aria-describedby={label}
        onClick={() => act(false)}>
        {processing === 'toggle' ? '처리 중...' : moderation.hidden ? '숨김 해제' : '댓글 숨기기'}
      </button>
      <button ref={trigger} type="button" aria-expanded={confirming} disabled={disabled}
        aria-describedby={label} className="cm-danger" onClick={() => confirm(!confirming)}>댓글 영구삭제</button>
    </div>
    {confirming && <div role="group" aria-label="댓글 영구삭제 확인" className="cm-confirm"
      onKeyDown={e => { if (e.key === 'Escape' && !disabled) { e.stopPropagation(); close(); } }}>
      <p>이 댓글을 영구삭제할까요? 삭제하면 복구할 수 없습니다.</p>
      <div>
        <button ref={cancel} type="button" disabled={disabled} onClick={close}>삭제 취소</button>
        <button type="button" disabled={disabled} className="cm-danger" onClick={() => act(true)}>
          {processing === 'delete' ? '삭제 중...' : '댓글 영구삭제 확인'}
        </button>
      </div>
    </div>}
  </li>;
}
