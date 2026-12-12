const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A date for display. A post date (YYYY-MM-DD) is already a day on the site's
 * calendar, so it shows as written: read as UTC midnight and shown in the
 * viewer's zone, it would be the day before west of UTC. A full timestamp
 * (a comment, a saved revision) shows in the viewer's time zone.
 */
export const formatDate = (value: string) =>
  new Date(value).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: '2-digit',
    ...(DATE_ONLY_PATTERN.test(String(value ?? '')) ? { timeZone: 'UTC' } : {})
  });
