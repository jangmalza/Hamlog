import type { Post, PostStatus } from '../data/blogData';
import type { PostRevision } from '../types/blog';

export const normalizePostStatus = (status?: PostStatus) => status ?? 'published';

export const getScheduledTimestamp = (value?: string) => {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
};

const MINUTE_MS = 60_000;

/**
 * True when a save would set a schedule time that has already passed: the
 * server shows such a post at once. A post may keep the schedule it was saved
 * with (it went public at that time), but a new or changed one must be ahead.
 */
export const isPastScheduleChange = (
  scheduledAt: string | undefined,
  savedScheduledAt?: string,
  now: number = Date.now()
) => {
  const scheduled = getScheduledTimestamp(scheduledAt);
  if (scheduled === null || scheduled > now) return false;
  const saved = getScheduledTimestamp(savedScheduledAt);
  // The schedule input has minute precision, so compare whole minutes.
  return saved === null || Math.floor(saved / MINUTE_MS) !== Math.floor(scheduled / MINUTE_MS);
};

export const PAST_SCHEDULE_MESSAGE =
  '예약 시간이 이미 지났습니다. 지금 공개하려면 공개를 고르고, 예약하려면 지금 이후 시간을 고르세요.';

/**
 * Whether a revision restore kept the post's publishing state. The server does
 * not apply a revision's schedule once it has passed (the post would go public
 * at once), so the post keeps its current status, schedule and date.
 */
export const restoreKeptPublishing = (
  revision: Pick<PostRevision, 'status' | 'scheduledAt'> | undefined,
  restored: Pick<Post, 'status' | 'scheduledAt'>
) => revision?.status === 'scheduled' && (
  normalizePostStatus(restored.status) !== 'scheduled'
  || getScheduledTimestamp(restored.scheduledAt) !== getScheduledTimestamp(revision.scheduledAt)
);

export const RESTORE_KEPT_PUBLISHING_NOTE =
  '이 리비전의 예약 시간은 이미 지나서 공개 상태와 발행일은 지금 그대로 두었습니다.';

/** The schedule a saved post keeps, if it is a scheduled post. */
export const getSavedSchedule = (post?: Pick<Post, 'status' | 'scheduledAt'> | null) =>
  post && normalizePostStatus(post.status) === 'scheduled' ? post.scheduledAt : undefined;

export const isPostVisible = (post: Post, now: number = Date.now()) => {
  if (Object.hasOwn(post, 'deletedAt') || Object.hasOwn(post, 'purgeRequestedAt')) return false;
  const status = normalizePostStatus(post.status);
  if (status === 'draft') return false;
  if (status === 'scheduled') {
    const scheduledAt = getScheduledTimestamp(post.scheduledAt);
    return scheduledAt !== null && scheduledAt <= now;
  }
  return true;
};

export const getPostStatusLabel = (status: PostStatus) => {
  switch (status) {
    case 'draft':
      return {
        label: '초안',
        className: 'bg-[var(--surface-muted)] text-[var(--text-muted)]'
      };
    case 'scheduled':
      return {
        label: '예약',
        className: 'bg-yellow-100 dark:bg-yellow-400/15 text-yellow-800 dark:text-yellow-200'
      };
    case 'published':
    default:
      return {
        label: '발행',
        className: 'bg-[var(--accent-soft)] text-[var(--accent-strong)]'
      };
  }
};
