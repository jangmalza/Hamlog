import { readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { dataDir, postsDir, postSaveIntentPath, revisionsDir } from '../config/paths.js';
import { syncDirectory, writeJsonAtomic } from '../utils/fsUtils.js';
import { readPosts, writePosts } from './postModel.js';
import { readPostRevisionFile, restorePostRevisionFile, writePostRevisions } from './revisionModel.js';

async function readSaveIntent() {
    let raw;
    try {
        raw = await readFile(postSaveIntentPath, 'utf8');
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }

    const intent = JSON.parse(raw);
    const { postId, previousPost, previousRevisions } = intent ?? {};
    if (typeof postId !== 'string' || !postId || path.basename(postId) !== postId
        || (previousPost !== null && (previousPost?.id !== postId || typeof previousPost.slug !== 'string' || !previousPost.slug))
        || (previousRevisions !== null && typeof previousRevisions !== 'string')) {
        throw new Error('Invalid post save intent');
    }
    return intent;
}

async function finishSave(intent) {
    // Make the index, individual files and history durable before removing
    // the record needed to undo them.
    await syncDirectory(postsDir);
    await syncDirectory(revisionsDir);
    await syncDirectory(dataDir);
    await unlink(postSaveIntentPath);
    try {
        await syncDirectory(dataDir);
    } catch (error) {
        // Keep the undo record available if removal could not be made durable.
        await writeJsonAtomic(postSaveIntentPath, intent);
        throw error;
    }
}

// Called before serving requests at startup and under the mutation lock before
// another write. Repeating a rollback restores the same post and history.
export async function recoverPendingPostSave() {
    const intent = await readSaveIntent();
    if (!intent) return;
    await syncDirectory(dataDir);

    const { postId, previousPost, previousRevisions } = intent;
    const posts = await readPosts();
    const index = posts.findIndex(post => post.id === postId);
    if (previousPost) {
        if (index === -1) posts.push(previousPost);
        else posts[index] = previousPost;
    } else if (index !== -1) {
        posts.splice(index, 1);
    }

    await writePosts(posts);
    await restorePostRevisionFile(postId, previousRevisions);
    await finishSave(intent);
}

// Caller holds the shared mutation lock. This intent is only for saves that
// change both post data and revision history.
export async function savePostWithRevisions(posts, postId, revisions, previousPost = null) {
    const previousRevisions = await readPostRevisionFile(postId);
    const intent = { postId, previousPost, previousRevisions };
    await writeJsonAtomic(postSaveIntentPath, intent);
    try {
        await syncDirectory(dataDir);
        await writePostRevisions(postId, revisions);
        await writePosts(posts, { indexLast: true });
        await finishSave(intent);
    } catch (error) {
        try {
            await recoverPendingPostSave();
        } catch (recoveryError) {
            console.error(`[PostSave] Recovery remains pending for ${postId}:`, recoveryError);
        }
        throw error;
    }
}
