import { useCallback, useEffect, useRef, useState, type SetStateAction } from 'react';
import { protectInput } from '../api/accessSession';
import { ApiError, isAuthenticationError } from '../api/client';
import { fetchAdminProfile, PROFILE_SIGNED_OUT_MESSAGE, updateProfile } from '../api/profileApi';
import { siteMeta, type SiteMeta } from '../data/blogData';
import { PROFILE_DRAFT_STORAGE_KEY } from '../utils/profileDraftStorage';
import { collectUploadLinks } from '../utils/uploadReferences';
const PROFILE_SAVED_NOTICE = '자기소개 정보가 저장되었습니다.';
const PROFILE_RECOVERED_NOTICE = '저장하지 않은 입력을 이 브라우저에서 다시 열었습니다. 저장하면 반영되고, 되돌리기를 누르면 저장된 내용으로 돌아갑니다.';
const PROFILE_OUTDATED_INPUT_NOTICE = '이 브라우저에 저장하지 않은 입력이 있었지만, 그사이 소개 정보가 바뀌어 열지 않았습니다.';

const equalValues = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

// Key order differs between a stored copy and a fresh server reply.
const sortKeys = (_key: string, value: unknown) => (
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)))
    : value
);
const sameProfile = (left: SiteMeta, right: SiteMeta) => (
  JSON.stringify(left, sortKeys) === JSON.stringify(right, sortKeys)
);

// Apply server normalization only to fields that still match the submitted draft.
// Collections such as stack are one field; social/display are merged per setting.
const mergeSavedFields = <T extends object>(submitted: T, current: T, saved: T): T => {
  const merged = { ...saved };
  for (const key of Object.keys(current) as (keyof T)[]) {
    if (!equalValues(current[key], submitted[key])) merged[key] = current[key];
  }
  return merged;
};

const mergeSavedProfile = (submitted: SiteMeta, current: SiteMeta, saved: SiteMeta): SiteMeta => ({
  ...mergeSavedFields(submitted, current, saved),
  social: mergeSavedFields(submitted.social, current.social, saved.social),
  display: mergeSavedFields(submitted.display, current.display, saved.display)
});

const normalizeProfileDraft = (profile: SiteMeta): SiteMeta => ({
  ...profile,
  favicon: profile.favicon ?? siteMeta.favicon ?? '/avatar.jpg',
  siteUrl: profile.siteUrl ?? siteMeta.siteUrl,
  social: {
    github: profile.social?.github ?? '',
    linkedin: profile.social?.linkedin ?? '',
    twitter: profile.social?.twitter ?? '',
    instagram: profile.social?.instagram ?? '',
    threads: profile.social?.threads ?? '',
    telegram: profile.social?.telegram ?? ''
  },
  stack: profile.stack ?? [],
  display: {
    ...siteMeta.display,
    ...(profile.display ?? {})
  }
});

// The input as a save sends it: text trimmed, an empty favicon falls back.
const toProfilePayload = (submitted: SiteMeta): SiteMeta => ({
  ...submitted,
  title: submitted.title.trim(),
  name: submitted.name.trim(),
  role: submitted.role.trim(),
  tagline: submitted.tagline.trim(),
  description: submitted.description.trim(),
  location: submitted.location.trim(),
  profileImage: submitted.profileImage.trim(),
  favicon: submitted.favicon?.trim() || '/avatar.jpg',
  email: submitted.email.trim(),
  siteUrl: submitted.siteUrl.trim(),
  now: submitted.now.trim(),
  titleSuffix: submitted.titleSuffix?.trim(),
  stack: submitted.stack,
  social: {
    github: submitted.social.github?.trim() ?? '',
    linkedin: submitted.social.linkedin?.trim() ?? '',
    twitter: submitted.social.twitter?.trim() ?? '',
    instagram: submitted.social.instagram?.trim() ?? '',
    threads: submitted.social.threads?.trim() ?? '',
    telegram: submitted.social.telegram?.trim() ?? ''
  },
  display: submitted.display
});

// The profile the server stores for that input: it also drops trailing slashes
// (with any spaces among them) from the site URL and empty stack and keyword
// items (server profileNormalizers.js).
const asStoredProfile = (input: SiteMeta): SiteMeta => {
  const payload = toProfilePayload(input);
  const items = (list: string[]) => list.map(item => String(item).trim()).filter(Boolean);
  return normalizeProfileDraft({
    ...payload,
    siteUrl: payload.siteUrl.replace(/[\s/]+$/, ''),
    stack: items(payload.stack),
    ...(payload.keywords ? { keywords: items(payload.keywords) } : {})
  });
};

const canUseStorage = () => typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

interface CachedProfileDraft {
  // The server copy the input was built on.
  base: SiteMeta;
  draft: SiteMeta;
  // What saves whose reply never came would store, as fingerprints, in the
  // order last sent: any of them may have reached the server, and the copy it
  // stored is then the base of the input.
  pending: string[];
  // The upload links those saves sent: image cleanup leaves those files alone
  // while a save may still land.
  pendingUploads: string[];
}

// Saves sent again and again while offline each add one: keep plenty, so a
// save that reached the server is still known after many that did not. Past
// the limit the oldest go first; the save in flight comes on top.
const MAX_PENDING_SAVES = 50;

// A short fingerprint of a profile (the 53-bit cyrb53 hash of its JSON with
// sorted keys): the browser copy keeps these rather than whole profiles, so
// it stays small enough to write on every key press.
const profileFingerprint = (profile: SiteMeta) => {
  const text = JSON.stringify(profile, sortKeys);
  let first = 0xdeadbeef;
  let second = 0x41c6ce57;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 2654435761);
    second = Math.imul(second ^ code, 1597334677);
  }
  first = Math.imul(first ^ (first >>> 16), 2246822507);
  first ^= Math.imul(second ^ (second >>> 13), 3266489909);
  second = Math.imul(second ^ (second >>> 16), 2246822507);
  second ^= Math.imul(first ^ (first >>> 13), 3266489909);
  return (4294967296 * (2097151 & second) + (first >>> 0)).toString(36);
};

// The server answered and refused: the save changed nothing there.
const refusedByServer = (error: unknown) => error instanceof ApiError && error.status >= 400 && error.status < 500;

// The browser copy of the latest input, kept with the server copy it was built
// on. It is reopened only on top of that same server copy, or on the copy a
// save recorded with it stored (its reply was lost): never without one, where
// saving would replace the real profile, and never on one changed elsewhere,
// where it would undo those changes. Returns what it wrote.
const writeCachedProfileDraft = (base: SiteMeta, draft: SiteMeta, pending: string[], pendingUploads: string[]) => {
  if (!canUseStorage()) return null;
  try {
    const cached: Partial<CachedProfileDraft> = pending.length === 0
      ? { base, draft }
      : pendingUploads.length === 0 ? { base, draft, pending } : { base, draft, pending, pendingUploads };
    const serialized = JSON.stringify(cached);
    window.localStorage.setItem(PROFILE_DRAFT_STORAGE_KEY, serialized);
    return serialized;
  } catch (error) {
    console.error('Failed to cache temporary profile draft', error);
    return null;
  }
};

const readCachedProfileText = () => {
  if (!canUseStorage()) return null;
  try {
    return window.localStorage.getItem(PROFILE_DRAFT_STORAGE_KEY);
  } catch {
    return null;
  }
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const stringsIn = (value: unknown) => (
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []
);

const readCachedProfileDraft = (): CachedProfileDraft | null => {
  if (!canUseStorage()) return null;
  try {
    const raw = window.localStorage.getItem(PROFILE_DRAFT_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    // An older copy without its server copy cannot be checked.
    if (!isRecord(parsed) || !isRecord(parsed.base) || !isRecord(parsed.draft)) return null;
    return {
      base: normalizeProfileDraft(parsed.base as unknown as SiteMeta),
      draft: normalizeProfileDraft(parsed.draft as unknown as SiteMeta),
      pending: stringsIn(parsed.pending),
      pendingUploads: stringsIn(parsed.pendingUploads)
    };
  } catch (error) {
    console.error('Failed to read cached temporary profile draft', error);
    return null;
  }
};

export const useProfile = () => {
  const [profileDraft, setProfileDraftState] = useState<SiteMeta | null>(null);
  const profileDraftRef = useRef<SiteMeta | null>(null);
  const versionRef = useRef<string>();
  const hasServerProfileRef = useRef(false);
  const savedProfileRef = useRef<SiteMeta | null>(null);
  const pendingSavesRef = useRef<string[]>([]);
  const pendingUploadsRef = useRef<string[]>([]);
  // What this page last wrote to the browser copy. A request that completes
  // later writes only while the copy is still that: another tab, or this
  // section opened again, may have written its own input there since.
  const cacheWrittenRef = useRef<string | null>(null);
  const saveInFlightRef = useRef(false);
  const loadsInFlightRef = useRef(0);
  // Whether the admin page is still open. One left before a request ends has
  // no screen left to show the result on, and writes nothing to the browser
  // copy: the copy belongs to the section opened since, if any, and the saves
  // recorded there tell the next load whether one landed.
  const mountedRef = useRef(true);
  const [savedProfile, setSavedProfileState] = useState<SiteMeta | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // The server copy the input builds on, kept in a ref too for request
  // completions.
  const setSavedProfile = useCallback((profile: SiteMeta | null) => {
    savedProfileRef.current = profile;
    setSavedProfileState(profile);
  }, []);

  const writeCache = useCallback((draft: SiteMeta | null) => {
    if (!draft || !savedProfileRef.current || !mountedRef.current) return;
    const written = writeCachedProfileDraft(
      savedProfileRef.current, draft, pendingSavesRef.current, pendingUploadsRef.current
    );
    if (written !== null) cacheWrittenRef.current = written;
  }, []);

  // Never leave if recent input was not persisted or another tab owns the copy.
  useEffect(() => protectInput(() => {
    const current = profileDraftRef.current;
    const base = savedProfileRef.current;
    if (!current || !base || sameProfile(current, base)) return true;
    const cached = readCachedProfileDraft();
    return Boolean(cached && sameProfile(cached.draft, current) && sameProfile(cached.base, base));
  }), []);

  const holdsCache = () => readCachedProfileText() === cacheWrittenRef.current;

  // Keep request completions and repeated same-turn actions in sync with the
  // newest input, without putting cache writes inside React state updaters.
  const setProfileDraft = useCallback((value: SetStateAction<SiteMeta | null>) => {
    const next = typeof value === 'function' ? value(profileDraftRef.current) : value;
    profileDraftRef.current = next;
    setProfileDraftState(next);
    writeCache(next);
  }, [writeCache]);

  const loadProfile = useCallback(async () => {
    // The first load, or a retry after it failed, may reopen input this
    // browser kept. Once a server copy is open, loading again is the revert
    // button, which discards the input.
    const recoverLocalInput = !hasServerProfileRef.current;
    const copyBefore = readCachedProfileText();
    loadsInFlightRef.current += 1;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const { profile, version } = await fetchAdminProfile();
      // The admin page was left meanwhile: opened again, it loads anew.
      if (!mountedRef.current) return;
      // Like a late save, the load writes the browser copy only if no one
      // else wrote there meanwhile: input another tab or this section opened
      // again wrote there is newer than this load. A first load has written
      // nothing yet, and goes by the copy as it was when the load began.
      const copyNow = readCachedProfileText();
      const ownsCopy = copyNow === cacheWrittenRef.current || (recoverLocalInput && copyNow === copyBefore);
      const normalized = normalizeProfileDraft(profile);
      versionRef.current = version;
      hasServerProfileRef.current = true;
      const cached = recoverLocalInput ? readCachedProfileDraft() : null;
      // A save whose reply never came may have reached the server: when the
      // server copy is what it stored, input typed after it builds on that copy.
      const landedAt = cached ? cached.pending.indexOf(profileFingerprint(normalized)) : -1;
      const base = landedAt >= 0 ? normalized : cached?.base;
      const unsavedInput = cached && base
        && !sameProfile(cached.draft, base)
        && !sameProfile(cached.draft, normalized)
        // A save that reached the server but lost its reply: the input is saved.
        && !sameProfile(asStoredProfile(cached.draft), normalized);
      const reopen = unsavedInput && sameProfile(base, normalized);
      // The server runs writes in the order they arrive, so the saves sent
      // before the one that landed are done. Later ones may still be waiting
      // there behind another write: reopened input keeps them, so a later load
      // still sees one land. Input that is not reopened takes them with it.
      pendingSavesRef.current = reopen ? cached.pending.slice(landedAt + 1) : [];
      // Their uploads stay with them; the server copy keeps those of the save
      // that landed in use.
      pendingUploadsRef.current = reopen && pendingSavesRef.current.length > 0 ? cached.pendingUploads : [];
      setSavedProfile(normalized);
      const draft = reopen ? cached.draft : normalized;
      profileDraftRef.current = draft;
      setProfileDraftState(draft);
      if (ownsCopy) writeCache(draft);
      if (reopen) setNotice(PROFILE_RECOVERED_NOTICE);
      else if (unsavedInput) setNotice(PROFILE_OUTDATED_INPUT_NOTICE);
    } catch (err) {
      const message = isAuthenticationError(err)
        ? PROFILE_SIGNED_OUT_MESSAGE
        : err instanceof Error && err.message
          ? err.message
          : '소개 정보를 불러오지 못했습니다.';
      if (hasServerProfileRef.current) {
        // A failed revert keeps the input that was built on the server copy.
        setError(`소개 정보를 다시 불러오지 못해 입력한 내용을 그대로 두었습니다. (${message})`);
        return;
      }
      // Without a server copy there is nothing safe to edit: placeholder
      // values or an old browser copy would overwrite the real profile on
      // save. The section shows its reload screen instead.
      profileDraftRef.current = null;
      setProfileDraftState(null);
      setSavedProfile(null);
      setError(message);
    } finally {
      loadsInFlightRef.current -= 1;
      setLoading(loadsInFlightRef.current > 0);
    }
  }, [setSavedProfile, writeCache]);

  const updateProfileField = useCallback(
    <K extends keyof SiteMeta>(key: K, value: SiteMeta[K]) => {
      setProfileDraft(prev => {
        if (!prev) return prev;
        return { ...prev, [key]: value };
      });
    },
    [setProfileDraft]
  );

  const updateProfileSocial = useCallback(
    (key: keyof SiteMeta['social'], value: string) => {
      setProfileDraft(prev => {
        if (!prev) return prev;
        return { ...prev, social: { ...prev.social, [key]: value } };
      });
    },
    [setProfileDraft]
  );

  const saveProfile = useCallback(async () => {
    const submitted = profileDraftRef.current;
    // While the profile loads (되돌리기), the input is about to be replaced
    // by a server copy read before this save could reach the server.
    if (!submitted || saveInFlightRef.current || loadsInFlightRef.current > 0) return;
    const requiredFields = [
      { key: 'title', label: '블로그 이름' },
      { key: 'name', label: '이름' },
      { key: 'role', label: '역할' },
      { key: 'description', label: '소개 문장' }
    ] as const;
    for (const field of requiredFields) {
      const value = String(submitted[field.key] ?? '').trim();
      if (!value) {
        setError(`${field.label}을(를) 입력하세요.`);
        return;
      }
    }
    saveInFlightRef.current = true;
    setSaving(true);
    setError('');
    setNotice('');
    // Until the reply comes, the browser copy keeps what this save would
    // store: if the reply is lost, the next load can tell whether it reached
    // the server. The same input sent before moves to the end, as sent last.
    const stored = asStoredProfile(submitted);
    const sent = profileFingerprint(stored);
    const pendingBefore = pendingSavesRef.current;
    const uploadsBefore = pendingUploadsRef.current;
    const pending = [...pendingBefore.filter(entry => entry !== sent).slice(-MAX_PENDING_SAVES), sent];
    pendingSavesRef.current = pending;
    pendingUploadsRef.current = [...new Set([...uploadsBefore, ...collectUploadLinks(stored)])];
    writeCache(profileDraftRef.current ?? submitted);
    try {
      const { profile: saved, version } = await updateProfile(toProfilePayload(submitted), versionRef.current);
      versionRef.current = version;
      const normalized = normalizeProfileDraft(saved);
      const ownsCache = holdsCache();
      pendingSavesRef.current = [];
      pendingUploadsRef.current = [];
      // The saved copy is the base of the input from here on.
      setSavedProfile(normalized);
      const current = profileDraftRef.current;
      const merged = current ? mergeSavedProfile(submitted, current, normalized) : current;
      profileDraftRef.current = merged;
      setProfileDraftState(merged);
      if (ownsCache) writeCache(merged);
      setNotice(PROFILE_SAVED_NOTICE);
    } catch (err) {
      // Unless a load has replaced them meanwhile: a refusal from the server
      // changed nothing there, so the pending saves go back to what they were;
      // any other failure may have reached it, and the save stays.
      if (pendingSavesRef.current === pending) {
        const ownsCache = holdsCache();
        if (refusedByServer(err)) {
          pendingSavesRef.current = pendingBefore;
          pendingUploadsRef.current = uploadsBefore;
        } else {
          pendingSavesRef.current = pending.slice(-MAX_PENDING_SAVES);
        }
        if (ownsCache) writeCache(profileDraftRef.current ?? submitted);
      }
      const message =
        err instanceof Error && err.message ? err.message : '저장에 실패했습니다.';
      setError(message);
    } finally {
      saveInFlightRef.current = false;
      setSaving(false);
    }
  }, [setSavedProfile, writeCache]);

  const currentNotice = notice === PROFILE_SAVED_NOTICE && savedProfile && !equalValues(profileDraft, savedProfile)
    ? '자기소개 정보가 저장되었습니다. 저장되지 않은 변경이 남아 있습니다.'
    : notice;

  return {
    profileDraft,
    setProfileDraft,
    loading,
    saving,
    error,
    notice: currentNotice,
    loadProfile,
    saveProfile,
    updateProfileField,
    updateProfileSocial
  };
};
