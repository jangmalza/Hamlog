import { useCallback, useEffect, useRef, useState } from 'react';
import { fetchAnalyticsSummary } from '../api/analyticsApi';
import type { AnalyticsSummary } from '../types/analytics';

const SUMMARY_REFRESH_INTERVAL_MS = 30_000;

export const useAnalyticsSummary = (enabled: boolean) => {
  const [days, setDays] = useState(7);
  const generation = useRef(0);
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const job = ++generation.current;
    setLoading(true);

    try {
      const nextSummary = await fetchAnalyticsSummary(days);
      if (job !== generation.current) return;
      setSummary(nextSummary);
      setError('');
    } catch (refreshError) {
      if (job !== generation.current) return;
      setError(refreshError instanceof Error
        ? refreshError.message
        : '방문자 통계를 불러오지 못했습니다.');
    } finally {
      if (job === generation.current) setLoading(false);
    }
  }, [enabled, days]);

  useEffect(() => {
    if (!enabled) return;

    void refresh();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, SUMMARY_REFRESH_INTERVAL_MS);

    return () => window.clearInterval(intervalId);
  }, [enabled, refresh]);

  return { summary, loading, error, refresh, days, setDays };
};
