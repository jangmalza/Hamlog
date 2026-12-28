import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { dataDir, postsDir, revisionsDir } from '../../config/paths.js';
import { writeCategories } from '../../models/categoryModel.js';
import { readPosts, writePosts } from '../../models/postModel.js';
import { readPostRevisionFile, readRevisionHead, restorePostRevisionFile, writePostRevisions } from '../../models/revisionModel.js';
import { syncDirectory, writeJsonAtomic } from '../../utils/fsUtils.js';
import { nextPostTimestamp } from '../../utils/postVersion.js';
import { isPostDeletionPending, isPostTrashed } from '../../utils/postVisibility.js';
import { normalizeCategoryKey } from '../../utils/normalizers/categoryNormalizers.js';

const intentPath = path.join(dataDir, 'category-change.json');

async function finish(intent) {
  await syncDirectory(postsDir);
  await syncDirectory(revisionsDir);
  await syncDirectory(dataDir);
  await unlink(intentPath);
  try {
    await syncDirectory(dataDir);
  } catch (error) {
    await writeJsonAtomic(intentPath, intent);
    throw error;
  }
}

// The shared write lock prevents other mutations until this undo record is cleared.
export async function recoverCategoryChange() {
  let raw;
  try {
    raw = await readFile(intentPath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  const intent = JSON.parse(raw);
  if (!Array.isArray(intent?.categories) || !Array.isArray(intent?.changes)) throw new Error('Invalid category journal');
  const posts = await readPosts();
  const byId = new Map(posts.map(post => [post.id, post]));
  for (const change of intent.changes) {
    const { id, category, updatedAt, revisions } = change;
    if (!byId.has(id) || !id || path.basename(id) !== id || typeof category !== 'string') {
      throw new Error('Invalid category change');
    }
    Object.assign(byId.get(id), { category, updatedAt });
    if (typeof revisions === 'string') await restorePostRevisionFile(id, revisions);
  }
  await writePosts(posts, { indexLast: true });
  await writeCategories(intent.categories);
  await finish(intent);
}

// Change only the active copy. Historical revisions keep their original category.
// A draft may already be assigned to a different category than its published post.
export async function syncCategories(categories, nextCategories, sources, destination, { moveOnly = false } = {}) {
  const keys = new Set(sources.map(normalizeCategoryKey));
  const matches = name => keys.has(normalizeCategoryKey(name));
  const posts = await readPosts();
  const changes = [];
  const revisionsToWrite = new Map();
  let reassignedCount = 0;
  for (const post of posts) {
    const trashed = isPostTrashed(post);
    if (isPostDeletionPending(post) || (moveOnly && trashed)) continue;
    const head = post.status !== 'draft' || post.trashedEditVersion
      ? await readRevisionHead(post.id, true) : null;
    const editing = head?.event === 'editing' && head.snapshot?.id === post.id &&
      (trashed ? head.savedAt === post.trashedEditVersion : head.baseUpdatedAt === (post.updatedAt ?? ''));
    const changeBase = matches(post.category);
    const changeDraft = editing && matches(head.snapshot.category);
    if (!changeBase && !changeDraft) continue;

    const change = { id: post.id, category: post.category, updatedAt: post.updatedAt };
    changes.push(change);
    if (!trashed) reassignedCount++;
    if (changeBase) post.category = destination;
    // Move beyond the version an open editor last saw, even for a discarded edit.
    post.updatedAt = nextPostTimestamp({
      updatedAt: Date.parse(head?.savedAt) > (Date.parse(post.updatedAt) || 0) ? head.savedAt : post.updatedAt
    });
    if (!editing) continue;
    change.revisions = await readPostRevisionFile(post.id);
    const revisions = JSON.parse(change.revisions);
    const active = revisions[0];
    if (changeDraft) active.snapshot.category = destination;
    if (!trashed) {
      active.baseUpdatedAt = post.updatedAt;
      active.savedAt = nextPostTimestamp(post);
      active.snapshot.updatedAt = active.savedAt;
    }
    revisionsToWrite.set(post.id, revisions);
  }

  if (!changes.length) {
    if (!moveOnly) await writeCategories(nextCategories);
    return 0;
  }
  const intent = { categories, changes };
  await writeJsonAtomic(intentPath, intent);
  try {
    await syncDirectory(dataDir);
    for (const [id, revisions] of revisionsToWrite) await writePostRevisions(id, revisions);
    await writePosts(posts, { indexLast: true });
    if (!moveOnly) await writeCategories(nextCategories);
    await finish(intent);
    return reassignedCount;
  } catch (error) {
    await recoverCategoryChange();
    throw error;
  }
}
