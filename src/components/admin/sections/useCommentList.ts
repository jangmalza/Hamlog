import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { fetchModerationComments } from '../../../api/commentModerationApi';
import type { CommentModerationPage, CommentQuery, CommentVisibilityFilter } from '../../../types/comment';
import { performCommentAction, type CommentCommand, type CommentOutcome } from './commentActions';

export const visibilityLabels = {
  all: '전체', public: '공개', hidden: '숨김', private: '원문 비공개', trashed: '원문 휴지통'
} as const;
export const visibilityTabs = Object.keys(visibilityLabels) as (keyof typeof visibilityLabels)[];

const fields = {
  page: 'cmPage', visibility: 'cmStatus', pageSize: 'cmSize', sort: 'cmSort',
  q: 'cmQ', postId: 'cmPost', from: 'cmFrom', to: 'cmTo', focusId: 'commentId'
} as const;
const defaults: CommentQuery = { page: 1, visibility: 'all', pageSize: 20, sort: 'newest' };

function readQuery(params: URLSearchParams): CommentQuery {
  const page = Number(params.get(fields.page));
  const status = params.get(fields.visibility);
  const visibility: CommentVisibilityFilter = status === 'deleted' ? 'deleted'
    : visibilityTabs.find(key => key === status) ?? 'all';
  return {
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    visibility,
    pageSize: params.get(fields.pageSize) === '50' ? 50 : 20,
    sort: params.get(fields.sort) === 'oldest' ? 'oldest' : 'newest',
    q: params.get(fields.q) ?? '',
    postId: params.get(fields.postId) ?? '',
    from: params.get(fields.from) ?? '',
    to: params.get(fields.to) ?? '',
    focusId: params.get(fields.focusId) ?? ''
  };
}

export function useCommentList() {
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => readQuery(params), [params]);
  const key = params.toString();
  const [result, setResult] = useState<{ key: string; data: CommentModerationPage }>();
  const [pending, setPending] = useState(true);
  const [busy, setBusy] = useState<CommentCommand>();
  const [readError, setReadError] = useState('');
  const [writeError, setWriteError] = useState('');
  const [outcome, setOutcome] = useState<CommentOutcome>();
  const request = useRef<AbortController>();
  const writing = useRef(false);
  const data = result?.key === key ? result.data : undefined;
  const loading = pending || (!readError && !data);

  const change = useCallback((patch: Partial<CommentQuery>, replace = !patch.page) => {
    // A dashboard link locates a comment once. User navigation cancels that target.
    const next = { ...query, focusId: '', page: 1, ...patch };
    const url = new URLSearchParams({ section: 'comments' });
    for (const field of Object.keys(fields) as (keyof CommentQuery)[]) {
      const value = next[field];
      if (value && value !== defaults[field]) url.set(fields[field], String(value));
    }
    setParams(url, { replace, preventScrollReset: true });
  }, [query, setParams]);

  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setReadError('');
    setWriteError('');
    try {
      const next = await fetchModerationComments(query, controller.signal);
      if (controller.signal.aborted) return false;
      const last = Math.max(1, Math.ceil(next.total / next.pageSize));
      if (next.page > last) {
        change({ page: last }, true);
      } else {
        setResult({ key, data: next });
      }
      return true;
    } catch (reason) {
      if (!controller.signal.aborted) {
        setReadError(reason instanceof Error ? reason.message : '댓글 목록을 불러오지 못했습니다.');
      }
      return false;
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }, [query, key, change]);

  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [refresh]);

  useEffect(() => {
    if (!outcome) return;
    // Failed rows stay available for inspection until explicitly dismissed.
    if (outcome.failures?.length && !outcome.undo) return;
    const timer = window.setTimeout(() => {
      setOutcome(outcome.failures?.length ? { ...outcome, undo: undefined } : undefined);
    }, outcome.undo ? 10000 : 4000);
    return () => window.clearTimeout(timer);
  }, [outcome]);

  const disabled = loading || !!busy || !!readError;
  const act = async (command: CommentCommand) => {
    if (writing.current || disabled) return false;
    writing.current = true;
    setBusy(command);
    setOutcome(undefined);
    setWriteError('');
    const original = request.current;
    try {
      let result: CommentOutcome | undefined;
      let message = '';
      try {
        result = await performCommentAction(command);
      } catch (reason) {
        message = reason instanceof Error ? reason.message : '댓글 관리 작업에 실패했습니다.';
      }
      // A write may already have committed. Never repeat it, even after a lost response.
      // Never reload the previous filter if navigation happened during a write.
      if (original !== request.current || original?.signal.aborted) return false;
      const refreshResult = refresh();
      const read = request.current;
      const refreshed = await refreshResult;
      if (read?.signal.aborted && !refreshed) return false;
      if (message) {
        setWriteError(message + (refreshed ? ' 최신 목록을 확인한 뒤 다시 시도해 주세요.' : ' 목록을 다시 불러온 뒤 진행해 주세요.'));
      } else {
        setOutcome(result);
      }
      return true;
    } finally {
      writing.current = false;
      setBusy(undefined);
    }
  };

  return {
    query, change, data, posts: result?.data.posts ?? [], loading, disabled, busy,
    error: writeError || readError, needsRefresh: !!readError, outcome, dismiss: () => setOutcome(undefined), act, refresh
  };
}
