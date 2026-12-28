import { useCallback, useEffect, useRef, useState } from 'react';
import { changeCategories, fetchCategorySnapshot, type CategoryChange, type CategorySnapshot } from '../api/categoryApi';
import type { Category } from '../types/category';
import { usePostStore } from '../store/postStore';

export function useCategoryManagement(onCategories: (categories: Category[]) => void) {
  const [data, setData] = useState<CategorySnapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const version = useRef('');
  const inFlight = useRef(false);
  const mounted = useRef(false);

  const run = useCallback(async (change?: CategoryChange) => {
    if (inFlight.current || (change && !version.current)) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = change ? await changeCategories(change, version.current) : await fetchCategorySnapshot();
      if (!mounted.current) return;
      version.current = result.version;
      onCategories(result.categories);
      setData(result);
      usePostStore.getState().invalidateEditorIndex();
      return result;
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '카테고리를 확인할 수 없습니다.');
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [onCategories]);

  useEffect(() => {
    mounted.current = true;
    void run();
    return () => { mounted.current = false; };
  }, [run]);

  return { data, busy, error, setError, run };
}
