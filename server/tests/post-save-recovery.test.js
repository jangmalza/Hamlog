import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';

const root = await fs.mkdtemp(path.join(tmpdir(), 'hamlog-save-recovery-'));
process.env.HAMLOG_DATA_DIR = path.join(root, 'data');
process.env.HAMLOG_UPLOAD_DIR = path.join(root, 'uploads');
const { dataDir, postsFilePath, postsDir, postSaveIntentPath, revisionsDir } = await import('../config/paths.js');
const { initializeDatabase } = await import('../services/db.js');
const {
  createPostService, updatePostService, restorePostRevisionService, recordPostViewService
} = await import('../services/postService.js');
const { writePosts } = await import('../models/postModel.js');
const { runWithDataStoreLock } = await import('../utils/storeLock.js');

const postPath = slug => path.join(postsDir, `${slug}.json`);
const revisionPath = id => path.join(revisionsDir, `${id}.json`);
const readJson = async filename => JSON.parse(await fs.readFile(filename, 'utf8'));
const readIndexPost = async id => (await readJson(postsFilePath)).find(post => post.id === id);

const restart = () => execFileSync(process.execPath, [
  '--input-type=module', '-e',
  'import { initializeDatabase } from "./server/services/db.js"; await initializeDatabase();'
], { env: process.env });
const verify = () => execFileSync(process.execPath, ['scripts/verify-data.js'], { env: process.env, stdio: 'pipe' });

beforeEach(async () => {
  await fs.rm(process.env.HAMLOG_DATA_DIR, { recursive: true, force: true });
  await initializeDatabase();
});
after(() => fs.rm(root, { recursive: true, force: true }));

const draft = slug => ({ slug, title: slug, status: 'draft' });
const create = async slug => {
  const result = await createPostService(draft(slug));
  assert.equal(result.success, true);
  return result.data;
};

async function assertSaved(post, event, previousHistory) {
  const stored = await readIndexPost(post.id);
  assert.equal(stored.updatedAt, post.updatedAt);
  assert.deepEqual(await readJson(postPath(post.slug)), stored);
  const [revision, ...history] = await readJson(revisionPath(post.id));
  assert.equal(revision.event, event);
  assert.deepEqual(revision.snapshot, stored);
  assert.deepEqual(history, previousHistory);
  await assert.rejects(fs.access(postSaveIntentPath), { code: 'ENOENT' });
  verify();
}

// Fail one disk operation. If deferRecovery is set, the journal stays on
// disk because the running process cannot read it to roll the write back.
function injectFailure(context, { renameTarget, unlinkTarget, deferRecovery = false }) {
  const rename = fs.rename;
  const unlink = fs.unlink;
  const readFile = fs.readFile;
  let failed = false;
  const diskError = () => Object.assign(new Error('Injected save I/O error'), { code: 'EIO' });
  context.mock.method(fs, 'rename', async (source, target) => {
    if (target === renameTarget && !failed) {
      failed = true;
      throw diskError();
    }
    return rename(source, target);
  });
  context.mock.method(fs, 'unlink', async target => {
    if (target === unlinkTarget && !failed) {
      failed = true;
      throw diskError();
    }
    return unlink(target);
  });
  context.mock.method(fs, 'readFile', async (target, options) => {
    if (deferRecovery && failed && target === postSaveIntentPath) throw diskError();
    return readFile(target, options);
  });
  syncBuiltinESMExports();
  return () => {
    context.mock.restoreAll();
    syncBuiltinESMExports();
  };
}

for (const [boundary, fault] of [
  ['revision replacement', post => ({ renameTarget: revisionPath(post.id) })],
  ['individual post replacement', () => ({ renameTarget: postPath('new-slug') })],
  ['old slug removal', post => ({ unlinkTarget: postPath(post.slug) })],
  ['index replacement', () => ({ renameTarget: postsFilePath })],
  ['journal removal', () => ({ unlinkTarget: postSaveIntentPath })]
]) {
  test(`restart rolls back an interrupted edit at ${boundary} and accepts the original retry`, async context => {
    const unrelated = await create('unrelated');
    const original = await create('old-slug');
    const previous = await readIndexPost(original.id);
    const previousHistory = await readJson(revisionPath(original.id));
    const updates = { title: 'Edited', slug: 'new-slug', expectedUpdatedAt: original.updatedAt };
    const stopFailure = injectFailure(context, { ...fault(original), deferRecovery: true });
    try {
      await assert.rejects(updatePostService(original.id, updates), { code: 'EIO' });
      await assert.rejects(runWithDataStoreLock(() => assert.fail('another write ran before recovery')), { code: 'EIO' });
    } finally {
      stopFailure();
    }
    assert.ok((await readJson(postSaveIntentPath)).previousPost);
    assert.throws(verify, error => error.status === 1 && String(error.stderr).includes('글 저장 복구 대기'));

    restart();
    assert.deepEqual(await readIndexPost(original.id), previous);
    assert.deepEqual(await readJson(postPath(original.slug)), previous);
    assert.deepEqual(await readJson(revisionPath(original.id)), previousHistory);
    await assert.rejects(fs.access(postPath(updates.slug)), { code: 'ENOENT' });
    assert.deepEqual(await readJson(postPath(unrelated.slug)), await readIndexPost(unrelated.id));
    verify();

    const retry = await updatePostService(original.id, updates);
    assert.equal(retry.success, true);
    assert.equal(retry.data.slug, updates.slug);
    await assertSaved(retry.data, 'updated', previousHistory);
    await assert.rejects(fs.access(postPath(original.slug)), { code: 'ENOENT' });
    assert.equal((await updatePostService(original.id, updates)).code, 'edit_conflict');
  });
}

test('a journal write error leaves the old save intact and allows an immediate retry', async context => {
  const original = await create('existing');
  const previous = await readIndexPost(original.id);
  const previousHistory = await readJson(revisionPath(original.id));
  const updates = { title: 'Edited', expectedUpdatedAt: original.updatedAt };
  const stopFailure = injectFailure(context, { renameTarget: postSaveIntentPath });
  try {
    await assert.rejects(updatePostService(original.id, updates), { code: 'EIO' });
  } finally {
    stopFailure();
  }
  await assert.rejects(fs.access(postSaveIntentPath), { code: 'ENOENT' });
  assert.deepEqual(await readIndexPost(original.id), previous);
  assert.deepEqual(await readJson(revisionPath(original.id)), previousHistory);
  const retry = await updatePostService(original.id, updates);
  assert.equal(retry.success, true);
  await assertSaved(retry.data, 'updated', previousHistory);
});

test('a retry in the same process rolls back pending files before attempting another edit', async context => {
  const original = await create('before-retry');
  const updates = { title: 'Edited', slug: 'after-retry', expectedUpdatedAt: original.updatedAt };
  const previousHistory = await readJson(revisionPath(original.id));
  const stopFailure = injectFailure(context, { unlinkTarget: postSaveIntentPath, deferRecovery: true });
  try {
    await assert.rejects(updatePostService(original.id, updates), { code: 'EIO' });
  } finally {
    stopFailure();
  }
  assert.equal((await readIndexPost(original.id)).slug, updates.slug);
  const retry = await updatePostService(original.id, updates);
  assert.equal(retry.success, true);
  await assertSaved(retry.data, 'updated', previousHistory);
});

test('a transient save failure rolls back before the API responds and accepts a retry with the same version', async context => {
  const { default: app } = await import('../app.js');
  const client = request.agent(app);
  await client.post('/api/auth/login').send({ password: process.env.ADMIN_PASSWORD }).expect(200);
  const created = await createPostService({
    slug: 'viewed-post', title: 'Original', status: 'published', contentHtml: '<p>Original text</p>'
  });
  assert.equal(created.success, true);
  const post = created.data;
  const previous = await readIndexPost(post.id);
  const previousHistory = await readJson(revisionPath(post.id));
  assert.equal((await recordPostViewService(post.slug)).data.views, 1);

  const save = () => client.put(`/api/posts/${post.id}`)
    .set('Host', 'hamlog.test').set('Origin', 'http://hamlog.test')
    .send({ title: 'Updated', expectedUpdatedAt: post.updatedAt });
  const stopFailure = injectFailure(context, { renameTarget: postPath(post.slug) });
  try {
    await save().expect(500);
  } finally {
    stopFailure();
  }
  await assert.rejects(fs.access(postSaveIntentPath), { code: 'ENOENT' });
  assert.deepEqual(await readIndexPost(post.id), previous);
  assert.deepEqual(await readJson(postPath(post.slug)), previous);
  assert.deepEqual(await readJson(revisionPath(post.id)), previousHistory);

  const retry = await save().expect(200);
  assert.equal(retry.body.title, 'Updated');
  assert.equal(retry.body.views, 1);
  await assertSaved(retry.body, 'updated', previousHistory);
});

test('a directory sync error after journal removal still allows rollback', { skip: process.platform === 'win32' }, async context => {
  const post = await create('sync-failure');
  const previous = await readIndexPost(post.id);
  const previousHistory = await readJson(revisionPath(post.id));
  const updates = { title: 'Edited', expectedUpdatedAt: post.updatedAt };
  const unlink = fs.unlink;
  const open = fs.open;
  let journalRemoved = false;
  let failed = false;
  context.mock.method(fs, 'unlink', async target => {
    await unlink(target);
    if (target === postSaveIntentPath) journalRemoved = true;
  });
  context.mock.method(fs, 'open', async (filename, ...options) => {
    const handle = await open(filename, ...options);
    if (journalRemoved && !failed && filename === dataDir) {
      failed = true;
      handle.sync = async () => { throw Object.assign(new Error('Injected directory sync error'), { code: 'EIO' }); };
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    await assert.rejects(updatePostService(post.id, updates), { code: 'EIO' });
    assert.ok(failed);
  } finally {
    context.mock.restoreAll();
    syncBuiltinESMExports();
  }
  await assert.rejects(fs.access(postSaveIntentPath), { code: 'ENOENT' });
  assert.deepEqual(await readIndexPost(post.id), previous);
  assert.deepEqual(await readJson(revisionPath(post.id)), previousHistory);
  const retry = await updatePostService(post.id, updates);
  assert.equal(retry.success, true);
  await assertSaved(retry.data, 'updated', previousHistory);
});

test('an interrupted creation is removed after restart and retry creates one post and one revision', async context => {
  const input = draft('creation');
  const stopFailure = injectFailure(context, { unlinkTarget: postSaveIntentPath, deferRecovery: true });
  try {
    await assert.rejects(createPostService(input), { code: 'EIO' });
  } finally {
    stopFailure();
  }
  const { postId } = await readJson(postSaveIntentPath);
  assert.ok(await readIndexPost(postId));
  assert.equal((await readJson(revisionPath(postId))).length, 1);
  restart();
  assert.deepEqual(await readJson(postsFilePath), []);
  await assert.rejects(fs.access(postPath(input.slug)), { code: 'ENOENT' });
  await assert.rejects(fs.access(revisionPath(postId)), { code: 'ENOENT' });
  const retry = await createPostService(input);
  assert.equal(retry.success, true);
  await assertSaved(retry.data, 'created', []);
});

test('abrupt exit during revision restore rolls back the post and baseline history', async () => {
  const original = await create('original');
  const previousHistory = await readJson(revisionPath(original.id));
  const legacy = { ...original, slug: 'current', title: 'Current', updatedAt: '2026-01-01T00:00:00.000Z' };
  await writePosts([legacy]);
  const previous = await readIndexPost(original.id);
  const previousRevisionFile = await fs.readFile(revisionPath(original.id), 'utf8');
  const args = [original.id, previousHistory[0].id, { expectedUpdatedAt: legacy.updatedAt }];
  const interrupted = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import fs from 'node:fs/promises';
    import { readFileSync } from 'node:fs';
    import { syncBuiltinESMExports } from 'node:module';
    import { postSaveIntentPath } from './server/config/paths.js';
    const unlink = fs.unlink;
    fs.unlink = async target => {
      if (target === postSaveIntentPath) process.exit(72);
      return unlink(target);
    };
    syncBuiltinESMExports();
    const { restorePostRevisionService } = await import('./server/services/postService.js');
    await restorePostRevisionService(...JSON.parse(readFileSync(0, 'utf8')));
  `], { env: process.env, input: JSON.stringify(args), encoding: 'utf8' });
  assert.equal(interrupted.status, 72, interrupted.stderr);
  assert.equal((await readIndexPost(original.id)).slug, original.slug);
  assert.deepEqual((await readJson(revisionPath(original.id))).map(revision => revision.event),
    ['restored', 'baseline', 'created']);

  restart();
  restart();
  assert.deepEqual(await readIndexPost(original.id), previous);
  assert.deepEqual(await readJson(postPath(legacy.slug)), previous);
  assert.equal(await fs.readFile(revisionPath(original.id), 'utf8'), previousRevisionFile);
  await assert.rejects(fs.access(postPath(original.slug)), { code: 'ENOENT' });
  const retry = await restorePostRevisionService(...args);
  assert.equal(retry.success, true);
  const history = await readJson(revisionPath(original.id));
  assert.equal(history[1].event, 'baseline');
  assert.deepEqual(history[1].snapshot, previous);
  await assertSaved(retry.data, 'restored', [history[1], ...previousHistory]);
});

test('category write failure rolls back the hierarchy, all affected posts and active working copies', async context => {
  const { readCategories } = await import('../models/categoryModel.js');
  const { updateCategory } = await import('../services/categoryService.js');
  const { categoriesFilePath } = await import('../config/paths.js');
  const { getManagementPostService } = await import('../services/postService.js');
  const first = (await createPostService({ slug: 'cat-a', title: 'first', status: 'published',
    category: '기존', contentHtml: '<p>원문</p>' })).data;
  const second = (await createPostService({ ...draft('cat-b'), category: '기존' })).data;
  const edit = await updatePostService(first.id, {
    expectedUpdatedAt: first.updatedAt, editAction: 'save', title: '비공개 수정 중'
  });
  assert.equal(edit.success, true);
  const before = await getManagementPostService(first.id);
  const original = await readCategories();
  const category = original.find(item => item.name === '기존');
  const stop = injectFailure(context, { renameTarget: categoriesFilePath });
  try {
    await assert.rejects(updateCategory(category.id, { name: '새 분류' }), { code: 'EIO' });
  } finally {
    stop();
  }
  assert.deepEqual(await readCategories(), original);
  assert.deepEqual(await getManagementPostService(first.id), before);
  assert.equal((await readIndexPost(second.id)).category, '기존');
  assert.equal((await readJson(postPath(first.slug))).category, '기존');
  await assert.rejects(fs.access(path.join(dataDir, 'category-change.json')), { code: 'ENOENT' });
  verify();
});
