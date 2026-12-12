import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { loadManagementPage, selectMatchingPosts, type ManagementPage, type SelectedPost } from '../../../api/managementApi';

const fields = ['q', 'status', 'category', 'descendants', 'series', 'tag', 'featured', 'review', 'date', 'from', 'to', 'sort', 'page', 'size'] as const;
export type Query = Partial<Record<typeof fields[number], string>>;

export function useManagementList() {
  const [params, setParams] = useSearchParams();
  const query = new URLSearchParams();
  for (const key of fields) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const filters: Query = Object.fromEntries(query);
  const key = query.toString();
  const [result, setResult] = useState<{ key: string; data: ManagementPage }>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const [selection, setSelection] = useState<Map<string, SelectedPost>>(new Map());
  const [selecting, setSelecting] = useState(false);
  const allRequest = useRef<AbortController>();
  const goTop = useRef(false);
  const lastQuery = useRef('');
  const refresh = useCallback(() => setRevision(value => value + 1), []);
  const update = useCallback((patch: Query, reset = false) => {
    if (patch.page || patch.size) goTop.current = true;
    setParams(current => {
      const next = new URLSearchParams(current);
      if (reset) fields.forEach(field => next.delete(field));
      if (!patch.page) next.delete('page');
      Object.entries(patch).forEach(([name, value]) => {
        if (value) next.set(name, value);
        else next.delete(name);
      });
      return next;
    }, { replace: !patch.page, preventScrollReset: true, flushSync: true });
  }, [setParams]);
  useEffect(() => {
    const controller = new AbortController();
    const delay = filters.q && lastQuery.current !== filters.q ? 240 : 0;
    lastQuery.current = filters.q ?? '';
    setLoading(true);
    setError('');
    const timer = window.setTimeout(async () => {
      try {
        const data = await loadManagementPage(key, controller.signal);
        if (controller.signal.aborted) return;
        if (data.page !== Number(filters.page ?? 1)) {
          setParams(current => {
            const next = new URLSearchParams(current);
            next.set('page', String(data.page));
            return next;
          }, { replace: true });
          return;
        }
        setResult({ key, data });
        // Stale selections must not retain an earlier title/version after a refresh.
        setSelection(previous => {
          if (!previous.size) return previous;
          const stale = data.posts.filter(post => previous.has(post.id) &&
            previous.get(post.id)?.updatedAt !== (post.updatedAt ?? ''));
          if (!stale.length) return previous;
          const next = new Map(previous);
          stale.forEach(post => next.delete(post.id));
          return next;
        });
        if (goTop.current) {
          goTop.current = false;
          window.scrollTo({ top: 0, behavior: 'instant' });
          document.getElementById('management-title')?.focus({ preventScroll: true });
        }
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '조회에 실패했습니다.');
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, delay);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [key, revision, filters.q, filters.page, setParams]);

  useEffect(() => {
    const deadline = result?.data.nextSchedule;
    if (!deadline) return;
    const check = () => { if (!document.hidden && Date.now() >= deadline) refresh(); };
    const timer = window.setTimeout(refresh, Math.min(2 ** 31 - 1, Math.max(1000, deadline - Date.now() + 50)));
    document.addEventListener('visibilitychange', check);
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check); };
  }, [refresh, result]);

  useEffect(() => {
    setSelecting(false);
    return () => allRequest.current?.abort();
  }, [key]);

  const selectAll = async () => {
    const controller = new AbortController();
    allRequest.current?.abort();
    allRequest.current = controller;
    setSelecting(true);
    try {
      const { selection: items } = await selectMatchingPosts(key, controller.signal);
      if (!controller.signal.aborted) setSelection(new Map(items.map(item => [item.id, item])));
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '전체 선택에 실패했습니다.');
    } finally {
      if (!controller.signal.aborted) setSelecting(false);
    }
  };
  return { data: result?.data, loading: loading || (!error && result?.key !== key), error, refresh, filters, update,
    selection, setSelection, selectAll, selecting };
}
