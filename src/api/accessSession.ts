import type { PostDraft } from '../types/admin';

// A top-level navigation to the protected page lets Access renew the cookie.
// Never follow a login URL supplied by a failed API call or replay its write.
const STORAGE_KEY = 'hamlog:access:resume';
const RETRY_INTERVAL = 60_000;
const RECOVERY_WINDOW = 30 * 60_000;
export const ACCESS_EXPIRED = 'hamlog:access-expired';

interface Resume {
  at: number;
  subject?: string;
  post?: { key: string; savedAt?: string; tag: string; base?: string };
  publish?: { status: PostDraft['status']; before: Omit<PostDraft, 'contentHtml' | 'contentJson'> };
  markdown?: string;
}

type Prepare = (resume: Resume) => boolean;
const writers = new Set<Prepare>();
let subject: string | undefined;
let recovery: Resume | undefined;
let navigating = false;

export function protectInput(prepare: Prepare) {
  writers.add(prepare);
  return () => { writers.delete(prepare); };
}

export const isReauthenticating = () => navigating;

function readPending(): Resume | undefined {
  const raw = sessionStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  const record: Resume = JSON.parse(raw);
  if (Number.isFinite(record?.at) && Date.now() - record.at < RECOVERY_WINDOW) return record;
  sessionStorage.removeItem(STORAGE_KEY);
}

export function accessConfirmed(id?: string) {
  if (subject !== id) recovery = undefined;
  subject = id;
  try {
    const pending = readPending();
    if (!pending) return;
    // Keep the loop guard even if /auth/me works but another Access path fails.
    if (id && pending.subject === id && pending.post) recovery = pending;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ at: pending.at }));
  } catch {
    // A session with disabled browser storage can still use the admin UI.
  }
}

export function takeResume(key: string) {
  if (!subject || recovery?.subject !== subject || recovery.post?.key !== key) return;
  const record = recovery;
  recovery = undefined;
  return record;
}

export function reauthenticate(manual = false): string {
  if (navigating || !/^\/admin(?:\/|$)/.test(location.pathname)) return '';
  try {
    const previous = readPending();
    if (!manual && previous && Date.now() - previous.at < RETRY_INTERVAL) {
      return '인증이 계속 거부되고 있습니다. Access 로그인과 접근 권한을 확인해 주세요.';
    }
    const record: Resume = { ...(subject ? {} : previous), at: Date.now() };
    if (subject) record.subject = subject;
    for (const prepare of writers) {
      if (!prepare(record)) return '입력을 안전하게 보관할 수 없어 이동을 멈췄습니다. 브라우저 저장 공간과 다른 탭의 복구본을 확인해 주세요.';
    }
    const raw = JSON.stringify(record);
    sessionStorage.setItem(STORAGE_KEY, raw);
    if (sessionStorage.getItem(STORAGE_KEY) !== raw) throw new Error('Session storage unavailable');
    const url = new URL('/admin', location.origin);
    const current = new URLSearchParams(location.search);
    for (const name of ['section', 'post', 'new', 'history', 'order', 'q', 'status', 'category', 'descendants',
      'series', 'tag', 'featured', 'review', 'date', 'from', 'to', 'sort', 'page', 'size',
      'commentId', 'cmQ', 'cmPost', 'cmFrom', 'cmTo', 'cmSort', 'cmStatus', 'cmPage', 'cmSize']) {
      const value = current.get(name);
      if (value) url.searchParams.set(name, value);
    }
    navigating = true;
    if (location.pathname + location.search === url.pathname + url.search) location.reload();
    else location.replace(url.href);
    return '';
  } catch {
    navigating = false;
    return '브라우저에 입력을 보관할 수 없어 자동 이동을 멈췄습니다. 현재 탭을 유지하고 새 탭에서 로그인해 주세요.';
  }
}
