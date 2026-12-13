import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PostDraft } from '../types/admin';
import { normalizeContentHtmlForDirtyCheck, normalizeContentJsonForDirtyCheck } from '../utils/postContent';

export type BrowserSaveStatus = 'idle' | 'pending' | 'saved' | 'error' | 'blocked';
interface SavedDraftReconciliation {
    previousId: string | null;
    savedId: string;
    draft: PostDraft;
    hasNewerChanges: boolean;
}

interface UseAutosaveProps {
    activeId: string | null;
    draft: PostDraft;
    setDraft: (draft: PostDraft) => void;
    setNotice: (message: string) => void;
    onLoadDraft: () => PostDraft; // To compare against
    getDraftBaseUpdatedAt: () => string | undefined;
    restoreDraftBaseUpdatedAt: (value: string | undefined) => void;
}

interface AutosavePayload {
    draft: Partial<PostDraft>;
    updatedAt: string;
    baseUpdatedAt?: string;
}

const RECOVERY_PROMPT_NOTICE = '임시 저장본이 있습니다. 복구 또는 삭제를 선택하세요.';
const RECOVERY_AFTER_SAVE_NOTICE = '서버 저장은 완료했습니다. 다른 브라우저 임시 저장본을 발견해 덮어쓰지 않았습니다. 복구 또는 삭제를 선택해 주세요.';
const RESTORE_OVERWRITE_CONFIRM = '임시 저장본을 복구하면 지금 입력한 내용이 사라집니다. 지금 입력한 내용은 브라우저와 서버 어디에도 보관되어 있지 않습니다. 임시 저장본으로 바꿀까요?';

// Only these notices ask for the restore/delete choice. Other notices merely
// mention recovery and must never act as a restore control.
export const isRecoveryPromptNotice = (notice: string) =>
    notice === RECOVERY_PROMPT_NOTICE || notice === RECOVERY_AFTER_SAVE_NOTICE;

const normalizeStoredDraft = (
    candidate: Partial<PostDraft>,
    fallback: PostDraft
): PostDraft => {
    const merged = { ...fallback, ...candidate };
    const stringValue = (value: unknown, fallbackValue: string) =>
        typeof value === 'string' ? value : fallbackValue;
    const validStatuses = new Set(['draft', 'scheduled', 'published']);

    return {
        ...merged,
        title: stringValue(merged.title, fallback.title),
        slug: stringValue(merged.slug, fallback.slug),
        summary: stringValue(merged.summary, fallback.summary),
        category: stringValue(merged.category, fallback.category),
        // HTML-only legacy drafts own their body. Inheriting the server JSON
        // here would hide their HTML and could misclassify it as an unchanged copy.
        contentJson: candidate.contentJson && typeof candidate.contentJson === 'object'
            ? candidate.contentJson
            : typeof candidate.contentHtml === 'string' ? undefined : fallback.contentJson,
        contentHtml: stringValue(merged.contentHtml, fallback.contentHtml),
        publishedAt: stringValue(merged.publishedAt, fallback.publishedAt),
        tags: Array.isArray(merged.tags)
            ? merged.tags.filter((tag): tag is string => typeof tag === 'string')
            : fallback.tags,
        series: stringValue(merged.series, fallback.series),
        seriesOrder: stringValue(merged.seriesOrder, fallback.seriesOrder),
        featured: typeof merged.featured === 'boolean' ? merged.featured : fallback.featured,
        cover: stringValue(merged.cover, fallback.cover),
        status: validStatuses.has(String(merged.status)) ? merged.status : fallback.status,
        scheduledAt: stringValue(merged.scheduledAt, fallback.scheduledAt),
        seoTitle: stringValue(merged.seoTitle, fallback.seoTitle),
        seoDescription: stringValue(merged.seoDescription, fallback.seoDescription),
        seoOgImage: stringValue(merged.seoOgImage, fallback.seoOgImage),
        seoCanonicalUrl: stringValue(merged.seoCanonicalUrl, fallback.seoCanonicalUrl),
        seoKeywords: stringValue(merged.seoKeywords, fallback.seoKeywords)
    };
};

const readAutosave = (key: string) => {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
};

const removeAutosave = (key: string) => {
    try {
        localStorage.removeItem(key);
        return true;
    } catch {
        return false;
    }
};

const getDraftAutosaveSignature = (draft: PostDraft) => JSON.stringify({
    title: draft.title,
    slug: draft.slug,
    summary: draft.summary,
    category: draft.category,
    content: normalizeContentJsonForDirtyCheck(draft.contentJson) ?? normalizeContentHtmlForDirtyCheck(draft.contentHtml),
    publishedAt: draft.publishedAt,
    tags: draft.tags,
    series: draft.series,
    seriesOrder: draft.seriesOrder,
    featured: draft.featured,
    cover: draft.cover,
    status: draft.status,
    scheduledAt: draft.scheduledAt,
    seoTitle: draft.seoTitle,
    seoDescription: draft.seoDescription,
    seoOgImage: draft.seoOgImage,
    seoCanonicalUrl: draft.seoCanonicalUrl,
    seoKeywords: draft.seoKeywords
});

const parseAutosavePayload = (raw: string): AutosavePayload | null => {
    try {
        const parsed = JSON.parse(raw) as Partial<AutosavePayload>;
        if (!parsed || typeof parsed !== 'object') return null;

        // Backward compatibility: old schema stored PostDraft directly.
        if ('title' in parsed && 'contentHtml' in parsed) {
            return {
                draft: parsed as unknown as PostDraft,
                updatedAt: new Date().toISOString()
            };
        }

        if (!parsed.draft || typeof parsed.draft !== 'object' || Array.isArray(parsed.draft)) return null;
        if (!parsed.updatedAt || typeof parsed.updatedAt !== 'string' || !Number.isFinite(Date.parse(parsed.updatedAt))) return null;
        return {
            draft: parsed.draft as PostDraft,
            updatedAt: parsed.updatedAt,
            baseUpdatedAt: typeof parsed.baseUpdatedAt === 'string' ? parsed.baseUpdatedAt : undefined
        };
    } catch {
        return null;
    }
};

const isDraftDifferent = (left: PostDraft, right: PostDraft) =>
    getDraftAutosaveSignature(left) !== getDraftAutosaveSignature(right);

export const useAutosave = ({
    activeId,
    draft,
    setDraft,
    setNotice,
    onLoadDraft,
    getDraftBaseUpdatedAt,
    restoreDraftBaseUpdatedAt
}: UseAutosaveProps) => {
    const autosaveKey = `hamlog_draft_${activeId || 'new'}`;
    const [autosaveUpdatedAt, setAutosaveUpdatedAt] = useState<string | null>(null);
    const [browserSaveStatus, setBrowserSaveStatus] = useState<BrowserSaveStatus>('idle');
    const [browserSavedAt, setBrowserSavedAt] = useState<string | null>(null);
    const hasRestorableDraft = Boolean(autosaveUpdatedAt);
    const baseline = useMemo(() => onLoadDraft(), [onLoadDraft]);
    const baselineSignature = useMemo(() => getDraftAutosaveSignature(baseline), [baseline]);
    const baseUpdatedAt = getDraftBaseUpdatedAt();
    const latest = useRef({ key: autosaveKey, draft, baseline, baselineSignature, baseUpdatedAt });
    latest.current = { key: autosaveKey, draft, baseline, baselineSignature, baseUpdatedAt };
    const initializedKey = useRef<string | null>(null);
    const blockedKeys = useRef(new Set<string>());
    const pending = useRef<{ key: string; draft: PostDraft; baselineSignature: string; baseUpdatedAt: string | undefined } | null>(null);
    const written = useRef(new Map<string, { signature: string; updatedAt: string; baseUpdatedAt?: string }>());
    const observed = useRef(new Map<string, string | null>());
    const retiredKeys = useRef(new Set<string>());
    const migrated = useRef<{ key: string; status: BrowserSaveStatus; updatedAt: string | null } | null>(null);

    const hasStorageConflict = useCallback((key: string) => {
        const raw = readAutosave(key);
        if (raw === (observed.current.get(key) ?? null)) return false;
        observed.current.set(key, raw);
        written.current.delete(key);
        if (raw === null) return false;
        // A different tab (or an older editor instance) owns this copy. Never
        // silently delete or replace it during a timer/lifecycle flush.
        blockedKeys.current.add(key);
        if (latest.current.key === key) {
            setAutosaveUpdatedAt(parseAutosavePayload(raw)?.updatedAt ?? new Date().toISOString());
            setBrowserSaveStatus('blocked');
            setNotice(RECOVERY_PROMPT_NOTICE);
        }
        return true;
    }, [setNotice]);

    const persistPending = useCallback((job: NonNullable<typeof pending.current>) => {
        if (retiredKeys.current.has(job.key) || blockedKeys.current.has(job.key) || hasStorageConflict(job.key)) return;
        const signature = getDraftAutosaveSignature(job.draft);
        if (signature === job.baselineSignature) {
            // Reverting to the saved version must not leave an obsolete recovery
            // draft that would reappear on the next visit.
            const removed = removeAutosave(job.key);
            if (removed) {
                written.current.delete(job.key);
                observed.current.set(job.key, null);
            }
            if (latest.current.key === job.key) {
                setBrowserSaveStatus(removed ? 'idle' : 'error');
                if (removed) setBrowserSavedAt(null);
            }
            if (pending.current === job) pending.current = null;
            return;
        }
        const previous = written.current.get(job.key);
        if (previous?.signature === signature && previous.baseUpdatedAt === job.baseUpdatedAt) {
            if (latest.current.key === job.key) {
                setBrowserSaveStatus('saved');
                setBrowserSavedAt(previous.updatedAt);
            }
            if (pending.current === job) pending.current = null;
            return;
        }
        try {
            const updatedAt = new Date().toISOString();
            const raw = JSON.stringify({ draft: job.draft, updatedAt, baseUpdatedAt: job.baseUpdatedAt });
            localStorage.setItem(job.key, raw);
            observed.current.set(job.key, raw);
            written.current.set(job.key, { signature, updatedAt, baseUpdatedAt: job.baseUpdatedAt });
            if (latest.current.key === job.key) {
                setBrowserSaveStatus('saved');
                setBrowserSavedAt(updatedAt);
            }
            if (pending.current === job) pending.current = null;
        } catch {
            if (latest.current.key === job.key) {
                setBrowserSaveStatus('error');
                setNotice('브라우저 임시 저장에 실패했습니다. 서버 저장으로 내용을 보관해 주세요.');
            }
        }
    }, [hasStorageConflict, setNotice]);

    const flushAutosave = useCallback(() => {
        const current = latest.current;
        if (initializedKey.current !== current.key || retiredKeys.current.has(current.key) || blockedKeys.current.has(current.key)) return;
        const job = { key: current.key, draft: current.draft, baselineSignature: current.baselineSignature, baseUpdatedAt: current.baseUpdatedAt };
        pending.current = job;
        persistPending(job);
    }, [persistPending]);

    // Only a document switch opens a recovery prompt. A save response for the same
    // document must not mistake our own new edits for an unrelated recovery copy.
    useEffect(() => {
        initializedKey.current = autosaveKey;
        retiredKeys.current.delete(autosaveKey);
        if (migrated.current?.key === autosaveKey) {
            blockedKeys.current.delete(autosaveKey);
            setAutosaveUpdatedAt(null);
            setBrowserSaveStatus(migrated.current.status);
            setBrowserSavedAt(migrated.current.updatedAt);
            migrated.current = null;
            return;
        }
        setBrowserSaveStatus('idle');
        setBrowserSavedAt(null);
        blockedKeys.current.delete(autosaveKey);
        const saved = readAutosave(autosaveKey);
        observed.current.set(autosaveKey, saved);
        if (!saved) {
            setAutosaveUpdatedAt(null);
            return;
        }

        const payload = parseAutosavePayload(saved);
        if (!payload) {
            if (removeAutosave(autosaveKey)) observed.current.set(autosaveKey, null);
            setAutosaveUpdatedAt(null);
            return;
        }

        const currentInit = latest.current.baseline;
        const storedDraft = normalizeStoredDraft(payload.draft, currentInit);
        written.current.set(autosaveKey, { signature: getDraftAutosaveSignature(storedDraft), updatedAt: payload.updatedAt, baseUpdatedAt: payload.baseUpdatedAt });
        if (isDraftDifferent(storedDraft, currentInit)) {
            blockedKeys.current.add(autosaveKey);
            setAutosaveUpdatedAt(payload.updatedAt);
            setBrowserSaveStatus('blocked');
            setNotice(RECOVERY_PROMPT_NOTICE);
        } else {
            setAutosaveUpdatedAt(null);
        }
    }, [autosaveKey, setNotice]);

    // Expensive serialization is debounced; lifecycle flushes still persist the
    // latest draft immediately without making a server request.
    useEffect(() => {
        if (retiredKeys.current.has(autosaveKey) || blockedKeys.current.has(autosaveKey)) return;
        const job = { key: autosaveKey, draft, baselineSignature, baseUpdatedAt };
        pending.current = job;
        setBrowserSaveStatus('pending');
        const timer = setTimeout(() => {
            if (pending.current === job) persistPending(job);
        }, 1000);
        return () => clearTimeout(timer);
    }, [draft, autosaveKey, baselineSignature, baseUpdatedAt, autosaveUpdatedAt, persistPending]);

    useEffect(() => {
        const onVisibilityChange = () => { if (document.visibilityState === 'hidden') flushAutosave(); };
        window.addEventListener('pagehide', flushAutosave);
        window.addEventListener('beforeunload', flushAutosave);
        document.addEventListener('visibilitychange', onVisibilityChange);
        return () => {
            window.removeEventListener('pagehide', flushAutosave);
            window.removeEventListener('beforeunload', flushAutosave);
            document.removeEventListener('visibilitychange', onVisibilityChange);
            // This snapshot belongs to the old document, even if a new document
            // rendered before React ran its effect cleanup.
            const job = pending.current;
            if (job) persistPending(job);
        };
    }, [flushAutosave, persistPending]);

    // A post switch must flush before its replacement schedules a new job.
    useEffect(() => () => {
        const job = pending.current;
        if (job?.key === autosaveKey) persistPending(job);
    }, [autosaveKey, persistPending]);

    const clearAutosave = useCallback(() => {
        if (pending.current?.key === autosaveKey) pending.current = null;
        if (!removeAutosave(autosaveKey)) {
            setBrowserSaveStatus('error');
            setNotice('브라우저 임시 저장본을 지우지 못했습니다. 브라우저 저장 권한을 확인해 주세요.');
            return false;
        }
        written.current.delete(autosaveKey);
        observed.current.set(autosaveKey, null);
        blockedKeys.current.delete(autosaveKey);
        setAutosaveUpdatedAt(null);
        setBrowserSavedAt(null);
        setBrowserSaveStatus('idle');
        return true;
    }, [autosaveKey, setNotice]);

    const reconcileSavedDraft = useCallback(({ previousId, savedId, draft: currentDraft, hasNewerChanges }: SavedDraftReconciliation) => {
        const previousKey = `hamlog_draft_${previousId || 'new'}`;
        const savedKey = `hamlog_draft_${savedId}`;
        if (pending.current && [previousKey, savedKey].includes(pending.current.key)) pending.current = null;
        // React may briefly render the accepted draft before its new ID. Its old
        // effect cleanup must not recreate the key we have just migrated.
        if (previousKey !== savedKey) retiredKeys.current.add(previousKey);
        const previousConflict = blockedKeys.current.has(previousKey) || hasStorageConflict(previousKey);
        const savedConflict = previousKey !== savedKey
            && (blockedKeys.current.has(savedKey) || hasStorageConflict(savedKey));
        if (previousConflict || savedConflict) {
            migrated.current = null;
            setNotice(RECOVERY_AFTER_SAVE_NOTICE);
            return;
        }
        blockedKeys.current.delete(previousKey);
        blockedKeys.current.delete(savedKey);
        setAutosaveUpdatedAt(null);
        if (!hasNewerChanges) {
            const previousRemoved = removeAutosave(previousKey);
            const savedRemoved = previousKey === savedKey ? previousRemoved : removeAutosave(savedKey);
            if (previousRemoved) observed.current.set(previousKey, null);
            if (savedRemoved) observed.current.set(savedKey, null);
            written.current.delete(previousKey);
            written.current.delete(savedKey);
            const status = previousRemoved && savedRemoved ? 'idle' : 'error';
            migrated.current = previousKey !== savedKey ? { key: savedKey, status, updatedAt: null } : null;
            setBrowserSaveStatus(status);
            setBrowserSavedAt(null);
            if (status === 'error') setNotice('서버 저장은 완료했지만 브라우저의 이전 임시 저장본을 정리하지 못했습니다.');
            return;
        }
        const updatedAt = new Date().toISOString();
        const savedBaseUpdatedAt = getDraftBaseUpdatedAt();
        const payload = JSON.stringify({ draft: currentDraft, updatedAt, baseUpdatedAt: savedBaseUpdatedAt });
        try {
            // New-post key migration is copy-before-delete to preserve recovery
            // data if storage is full or unavailable.
            localStorage.setItem(savedKey, payload);
            observed.current.set(savedKey, payload);
            written.current.set(savedKey, { signature: getDraftAutosaveSignature(currentDraft), updatedAt, baseUpdatedAt: savedBaseUpdatedAt });
            const previousRemoved = savedKey === previousKey || removeAutosave(previousKey);
            if (savedKey !== previousKey && previousRemoved) observed.current.set(previousKey, null);
            if (savedKey !== previousKey) written.current.delete(previousKey);
            const status = previousRemoved ? 'saved' : 'error';
            migrated.current = previousKey !== savedKey ? { key: savedKey, status, updatedAt } : null;
            setBrowserSaveStatus(status);
            setBrowserSavedAt(updatedAt);
            if (!previousRemoved) setNotice('추가 입력은 새 글의 브라우저 임시 저장본에 보관했지만 이전 임시 저장본을 정리하지 못했습니다.');
        } catch {
            try {
                localStorage.setItem(previousKey, payload);
                observed.current.set(previousKey, payload);
            } catch { /* Preserve any existing copy. */ }
            migrated.current = previousKey !== savedKey ? { key: savedKey, status: 'error', updatedAt: null } : null;
            setBrowserSaveStatus('error');
            setNotice('저장 중 추가한 내용은 아직 서버에 저장되지 않았고 브라우저 임시 저장도 실패했습니다. 다시 저장해 주세요.');
        }
    }, [getDraftBaseUpdatedAt, hasStorageConflict, setNotice]);

    // Access may expire before the one-second debounce fires. Confirm the
    // actual bytes on disk, including the base version, before leaving the tab.
    const preserveForAccess = useCallback((current: PostDraft) => {
        const state = latest.current;
        if (!isDraftDifferent(current, state.baseline)) return undefined;
        if (state.key !== autosaveKey || initializedKey.current !== autosaveKey || blockedKeys.current.has(autosaveKey)) return false;
        const job = { key: autosaveKey, draft: current, baselineSignature: state.baselineSignature, baseUpdatedAt: getDraftBaseUpdatedAt() };
        pending.current = job;
        persistPending(job);
        const raw = readAutosave(autosaveKey);
        if (!raw || blockedKeys.current.has(autosaveKey) || raw !== observed.current.get(autosaveKey)) return false;
        const payload = parseAutosavePayload(raw);
        if (!payload || payload.baseUpdatedAt !== job.baseUpdatedAt ||
            isDraftDifferent(normalizeStoredDraft(payload.draft, state.baseline), current)) return false;
        return payload.updatedAt;
    }, [autosaveKey, getDraftBaseUpdatedAt, persistPending]);

    const handleRestoreAutosave = useCallback((expectedTime?: string) => {
        const saved = readAutosave(autosaveKey);
        if (!saved) return;

        const payload = parseAutosavePayload(saved);
        if (!payload) {
            setNotice('복구에 실패했습니다.');
            return;
        }

        if (expectedTime && (payload.updatedAt !== expectedTime || payload.baseUpdatedAt !== getDraftBaseUpdatedAt()
            || observed.current.get(autosaveKey) !== saved)) return;
        const serverDraft = onLoadDraft();
        const restored = normalizeStoredDraft(payload.draft, serverDraft);
        // While the recovery choice is pending, local autosave is paused for this
        // key and server saves are blocked, so input typed since then exists only
        // in the editor. Replacing it must be an explicit decision.
        const current = latest.current;
        const wouldLoseInput = current.key === autosaveKey
            && isDraftDifferent(current.draft, serverDraft)
            && isDraftDifferent(current.draft, restored);
        if (expectedTime && wouldLoseInput) return;
        if (wouldLoseInput && !window.confirm(RESTORE_OVERWRITE_CONFIRM)) {
            setNotice('복구를 취소했습니다. 지금 입력한 내용은 편집기에 그대로 있습니다.');
            return;
        }

        observed.current.set(autosaveKey, saved);
        blockedKeys.current.delete(autosaveKey);
        restoreDraftBaseUpdatedAt(payload.baseUpdatedAt);
        setDraft(restored);
        setAutosaveUpdatedAt(null);
        setNotice(expectedTime ? '재인증 후 편집 내용을 복구했습니다. 저장하려면 저장 버튼을 눌러 주세요.' : '임시 저장된 내용을 복구했습니다.');
        return true;
    }, [autosaveKey, getDraftBaseUpdatedAt, onLoadDraft, restoreDraftBaseUpdatedAt, setDraft, setNotice]);

    const discardAutosave = useCallback(() => {
        if (clearAutosave()) setNotice('임시 저장본을 삭제했습니다.');
    }, [clearAutosave, setNotice]);

    return {
        clearAutosave,
        handleRestoreAutosave,
        discardAutosave,
        hasRestorableDraft,
        autosaveUpdatedAt,
        browserSaveStatus,
        browserSavedAt,
        flushAutosave,
        preserveForAccess,
        reconcileSavedDraft
    };
};
