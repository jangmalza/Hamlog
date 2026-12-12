import { randomUUID } from 'crypto';
import { mkdir, readFile, rm, stat } from 'fs/promises';
import path from 'path';
import { dataDir, revisionsDir } from '../config/paths.js';
import { toPostSummaries } from '../utils/postSummaries.js';
import { writeFileAtomic, writeJsonAtomic } from '../utils/fsUtils.js';

const MAX_REVISIONS_PER_POST = 25;
const VALID_REVISION_EVENTS = new Set(['baseline', 'created', 'updated', 'restored', 'editing', 'discarded']);

const cloneJson = (value) => JSON.parse(JSON.stringify(value));

const getRevisionFilePath = (postId) => path.join(revisionsDir, `${postId}.json`);

const normalizeRevisionEvent = (event) => (
    VALID_REVISION_EVENTS.has(event) ? event : 'updated'
);

const normalizeRevision = (revision) => {
    if (!revision || typeof revision !== 'object') return revision;

    const snapshot = revision.snapshot && typeof revision.snapshot === 'object'
        ? cloneJson(revision.snapshot)
        : null;

    return {
        id: typeof revision.id === 'string' && revision.id
            ? revision.id
            : `revision-${randomUUID()}`,
        postId: typeof revision.postId === 'string' && revision.postId
            ? revision.postId
            : snapshot?.id || '',
        savedAt: typeof revision.savedAt === 'string' && revision.savedAt
            ? revision.savedAt
            : new Date().toISOString(),
        event: normalizeRevisionEvent(revision.event),
        ...(typeof revision.baseUpdatedAt === 'string' ? { baseUpdatedAt: revision.baseUpdatedAt } : {}),
        title: typeof revision.title === 'string' ? revision.title : snapshot?.title || '',
        slug: typeof revision.slug === 'string' ? revision.slug : snapshot?.slug || '',
        status: snapshot?.status ?? revision.status ?? 'draft',
        snapshot
    };
};

export function buildPostRevision(post, event = 'updated') {
    return normalizeRevision({
        id: `revision-${randomUUID()}`,
        postId: post.id,
        savedAt: new Date().toISOString(),
        event,
        title: post.title,
        slug: post.slug,
        status: post.status,
        snapshot: cloneJson(post)
    });
}

export async function ensureRevisionsStorage() {
    await mkdir(dataDir, { recursive: true });
    await mkdir(revisionsDir, { recursive: true });
}

export async function readPostRevisionFile(postId) {
    try {
        return await readFile(getRevisionFilePath(postId), 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

// Only the current revision can be an active working copy. Cache its metadata
// separately from the 25 potentially large snapshots. Atomic writes and restores
// change the file signature, including when they occur outside this process.
const headCache = new Map();
export async function readRevisionHead(postId, summaryOnly = false) {
    const file = getRevisionFilePath(postId);
    if (!summaryOnly) return JSON.parse(await readPostRevisionFile(postId) ?? '[]')[0];
    const info = await stat(file, { bigint: true }).catch(error => {
        if (error.code !== 'ENOENT') throw error;
    });
    if (!info) {
        headCache.delete(file);
        return undefined;
    }
    const version = `${info.ino}:${info.size}:${info.mtimeNs}:${info.ctimeNs}`;
    const cached = headCache.get(file);
    if (cached?.version === version) return cached.head;
    const first = await readRevisionHead(postId);
    const head = first?.snapshot && ['editing', 'discarded'].includes(first.event)
        ? { ...first, snapshot: toPostSummaries([first.snapshot])[0] } : undefined;
    if (headCache.size >= 5000) headCache.delete(headCache.keys().next().value);
    headCache.set(file, { version, head });
    return head;
}

export async function readPostRevisions(postId) {
    const raw = await readPostRevisionFile(postId);
    const parsed = raw === null ? [] : JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(normalizeRevision) : [];
}

export async function restorePostRevisionFile(postId, raw) {
    if (raw === null) return deletePostRevisions(postId);
    await ensureRevisionsStorage();
    await writeFileAtomic(getRevisionFilePath(postId), raw);
}

export async function writePostRevisions(postId, revisions) {
    await ensureRevisionsStorage();
    const normalized = revisions
        .map(normalizeRevision)
        .slice(0, MAX_REVISIONS_PER_POST);
    await writeJsonAtomic(getRevisionFilePath(postId), normalized);
}

export async function createPostRevision(post, event = 'updated') {
    const revision = buildPostRevision(post, event);
    const revisions = await readPostRevisions(post.id);
    await writePostRevisions(post.id, [revision, ...revisions]);
    return revision;
}

export async function deletePostRevisions(postId) {
    headCache.delete(getRevisionFilePath(postId));
    await rm(getRevisionFilePath(postId), { force: true });
}
