import { deleteModeratedComment, setCommentsHidden, updateModeratedComment } from '../../../api/commentModerationApi';
import type { CommentAction, CommentTarget, ModeratedComment } from '../../../types/comment';

type Target = CommentTarget & { label: string };
type Undo = { kind: 'single'; item: CommentTarget } | { kind: 'bulk'; items: Target[] };
export type CommentCommand =
  | { action: CommentAction; comment: ModeratedComment }
  | { action: 'bulk'; comments: ModeratedComment[]; hidden: boolean }
  | { action: 'undo'; undo: Undo };

export interface CommentOutcome {
  message: string;
  undo?: Undo;
  failures?: { id: string; label: string; message: string }[];
}

const target = (comment: ModeratedComment): CommentTarget => ({
  id: comment.id, expectedVersion: comment.moderation.version
});

async function changeMany(items: Target[], hidden: boolean, reversing = false): Promise<CommentOutcome> {
  const byId = new Map(items.map(item => [item.id, item]));
  const results = await setCommentsHidden(items.map(({ id, expectedVersion }) => ({ id, expectedVersion })), hidden);
  const failures = [];
  const changed: Target[] = [];
  for (const result of results) {
    const item = byId.get(result.id);
    if (!item) throw new Error('처리 결과를 확인하지 못했습니다.');
    byId.delete(result.id);
    if (result.status === 'failed') {
      failures.push({ id: result.id, label: item.label, message: result.message });
    } else if (result.status === 'changed') {
      changed.push({ ...item, expectedVersion: result.version });
    }
  }
  if (byId.size) throw new Error('일부 댓글의 처리 결과를 확인하지 못했습니다.');
  const unchanged = results.length - changed.length - failures.length;
  const verb = reversing ? '실행 취소' : hidden ? '숨김' : '숨김 해제';
  const summary = [verb + ' ' + changed.length + '개'];
  if (unchanged) summary.push('변경 없음 ' + unchanged + '개');
  if (failures.length) summary.push('실패 ' + failures.length + '개');
  return {
    message: summary.join(' · '),
    failures,
    // Only reverse rows altered by this request, using their returned versions.
    undo: hidden && changed.length ? { kind: 'bulk', items: changed } : undefined
  };
}

export async function performCommentAction(command: CommentCommand): Promise<CommentOutcome> {
  if (command.action === 'bulk') {
    const items = command.comments.map(comment => ({
      ...target(comment), label: comment.author + ' · ' + comment.content.slice(0, 45)
    }));
    return changeMany(items, command.hidden);
  }
  if (command.action === 'undo') {
    if (command.undo.kind === 'bulk') return changeMany(command.undo.items, false, true);
    await updateModeratedComment(command.undo.item, { hidden: false });
    return { message: '댓글 숨김을 취소했습니다.' };
  }
  const item = target(command.comment);
  if (command.action === 'delete') {
    await deleteModeratedComment(item);
    return { message: '댓글을 영구삭제했습니다.' };
  }
  if (command.action === 'toggle') {
    const hidden = !command.comment.moderation.hidden;
    const updated = await updateModeratedComment(item, { hidden });
    return hidden
      ? { message: '댓글을 숨겼습니다.', undo: { kind: 'single', item: target(updated) } }
      : { message: '숨김을 해제했습니다. 원문이 공개된 경우에만 보입니다.' };
  }
  const updated = await updateModeratedComment(item, { action: command.action });
  if (command.action === 'trash') return { message: '댓글을 휴지통으로 이동했습니다.' };
  return { message: updated.moderation.hidden ? '댓글을 숨김 상태로 복원했습니다.'
    : updated.post.publicVisible ? '댓글을 공개 상태로 복원했습니다.' : '댓글을 복원했습니다. 원문은 비공개입니다.' };
}
