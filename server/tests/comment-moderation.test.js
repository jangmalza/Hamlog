import test, { beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';

const root = await mkdtemp(path.join(tmpdir(), 'hamlog-comment-moderation-'));
process.env.HAMLOG_DATA_DIR = path.join(root, 'data');
process.env.HAMLOG_UPLOAD_DIR = path.join(root, 'uploads');
process.env.JWT_SECRET ||= 'test-secret';
process.env.ADMIN_PASSWORD ||= 'test-password';
// Exercise the site day independently of UTC and of the server's local time.
process.env.ANALYTICS_TIME_ZONE = 'America/New_York';
const { default: app } = await import('../app.js');
const { initializeDatabase } = await import('../services/db.js');
const { writePosts } = await import('../models/postModel.js');
const { readComments, writeComments } = await import('../models/commentModel.js');

beforeEach(async () => {
    await initializeDatabase();
    await writePosts([{ id: 'post', slug: 'moderation-post', title: '관리 대상 글', status: 'published', publishedAt: '2026-01-01', sections: [] }]);
    await writeComments([
        { id: 'one', postId: 'post', author: '작성자', content: '공개 댓글', createdAt: '2026-01-01T00:00:00.000Z', password: 'author-password' },
        { id: 'two', postId: 'post', author: '다른 작성자', content: '<img onerror=alert(1)>', createdAt: '2026-01-02T00:00:00.000Z', password: 'other-password', hiddenAt: '' }
    ]);
});
after(() => rm(root, { recursive: true, force: true }));

const trusted = builder => builder.set('Origin', 'http://hamlog.test').set('Host', 'hamlog.test');
const login = async () => (await request(app).post('/api/auth/login').send({ password: process.env.ADMIN_PASSWORD }).expect(200)).headers['set-cookie'];
const list = cookies => request(app).get('/api/comments/moderation').set('Cookie', cookies).expect(200);

test('comment moderation requires authentication and trusted origin before mutations', async () => {
    await request(app).get('/api/comments/moderation').expect(401);
    await request(app).patch('/api/comments/moderation/one').send({ hidden: true }).expect(401);
    await request(app).post('/api/comments/moderation/bulk').send({ hidden: true }).expect(401);
    await request(app).delete('/api/comments/moderation/one').send({}).expect(401);
    const cookies = await login();
    await request(app).post('/api/comments/moderation/bulk').set('Cookie', cookies)
        .set('Origin', 'https://foreign.example').send({ hidden: true, items: [] }).expect(403);
    for (const method of ['patch', 'delete']) {
        await request(app)[method]('/api/comments/moderation/one').set('Cookie', cookies)
            .set('Origin', 'https://foreign.example').send({ expectedVersion: '2026-01-01T00:00:00.000Z', hidden: true }).expect(403);
    }
    assert.equal((await readComments()).length, 2);
});

test('hide and show are version checked and never expose hidden comments or password data publicly', async () => {
    const cookies = await login();
    const before = await list(cookies);
    assert.equal(before.headers['cache-control'], 'no-store');
    assert.equal(before.body.total, 2);
    assert.equal(JSON.stringify(before.body).includes('password'), false);
    const first = before.body.comments.find(comment => comment.id === 'one');
    assert.equal(first.post.title, '관리 대상 글');
    const patch = data => trusted(request(app).patch('/api/comments/moderation/one').set('Cookie', cookies)).send(data);
    await patch({ hidden: true }).expect(428);
    await patch({ hidden: 'true', expectedVersion: first.moderation.version }).expect(400);
    const hidden = (await patch({ hidden: true, expectedVersion: first.moderation.version }).expect(200)).body.comment;
    assert.equal(hidden.moderation.hidden, true);
    assert.equal(hidden.post.slug, 'moderation-post');
    assert.notEqual(hidden.moderation.version, first.moderation.version);
    assert.deepEqual((await request(app).get('/api/comments?postId=post').expect(200)).body.comments, []);
    assert.deepEqual((await request(app).get('/api/comments?postId=post').set('Cookie', cookies).expect(200)).body.comments, []);
    await patch({ hidden: false, expectedVersion: first.moderation.version }).expect(409);
    await patch({ hidden: false, expectedVersion: hidden.moderation.version }).expect(200);
    const visible = (await request(app).get('/api/comments?postId=post').expect(200)).body.comments;
    assert.deepEqual(visible.map(comment => comment.id), ['one']);
    assert.deepEqual(Object.keys(visible[0]).sort(), ['id', 'postId', 'author', 'content', 'createdAt'].sort());
});

test('only a current trash version permits permanent admin deletion and public author deletion stays intact', async () => {
    const cookies = await login();
    const comment = (await list(cookies)).body.comments.find(comment => comment.id === 'two');
    const remove = data => trusted(request(app).delete('/api/comments/moderation/two').set('Cookie', cookies)).send(data);
    await remove({}).expect(428);
    await remove({ expectedVersion: 'old' }).expect(409);
    await remove({ expectedVersion: comment.moderation.version }).expect(409);
    const deleted = await patchComment(cookies, comment, { action: 'trash' }).expect(200);
    await remove({ expectedVersion: comment.moderation.version }).expect(409);
    const expectedVersion = deleted.body.comment.moderation.version;
    await remove({ expectedVersion }).expect(204);
    await remove({ expectedVersion }).expect(404);
    await trusted(request(app).delete('/api/comments/one')).send({ password: 'wrong' }).expect(403);
    await trusted(request(app).delete('/api/comments/one')).send({ password: 'author-password' }).expect(200);
    assert.deepEqual(await readComments(), []);
});

test('admin list paginates and filters while retaining comments on private, trashed and missing posts', async () => {
    const cookies = await login();
    for (const query of ['page=0', 'page=nope', 'pageSize=0', 'visibility=unknown', 'page=1&page=2']) {
        await request(app).get(`/api/comments/moderation?${query}`).set('Cookie', cookies).expect(400);
    }
    const firstPage = (await request(app).get('/api/comments/moderation?pageSize=1').set('Cookie', cookies).expect(200)).body;
    assert.equal(firstPage.total, 2);
    assert.equal(firstPage.hasMore, true);
    assert.equal(firstPage.comments[0].id, 'two');
    assert.equal((await request(app).get('/api/comments/moderation?visibility=hidden').set('Cookie', cookies)).body.total, 1);
    await writePosts([{ id: 'post', slug: 'moderation-post', title: '관리 대상 글', status: 'draft', deletedAt: '2026-01-03T00:00:00.000Z', publishedAt: '2026-01-01', sections: [] }]);
    assert.equal((await list(cookies)).body.comments[0].post.status, 'trashed');
    await request(app).get('/api/comments?postId=post').expect(404);
    await writePosts([]);
    assert.equal((await list(cookies)).body.comments[0].post.status, 'missing');
});

const getPage = async (cookies, query) => (
    await request(app).get('/api/comments/moderation').set('Cookie', cookies).query(query).expect(200)
).body;
const ids = page => page.comments.map(comment => comment.id);
const select = comment => ({ id: comment.id, expectedVersion: comment.moderation.version });
const patchComment = (cookies, comment, patch) => (
    trusted(request(app).patch('/api/comments/moderation/' + comment.id).set('Cookie', cookies))
        .send({ expectedVersion: comment.moderation.version, ...patch })
);
const bulk = (cookies, body) => trusted(request(app).post('/api/comments/moderation/bulk').set('Cookie', cookies)).send(body);
const makeComment = (id, postId, extra = {}) => ({
    id, postId, author: '독자', content: '좋은 글', createdAt: '2026-01-03T12:00:00Z', password: 'private-field', ...extra
});

test('moderation counts distinguish actual visibility from manual hiding and retain all post choices', async () => {
    const cookies = await login();
    const post = (id, extra = {}) => ({
        id, slug: id + '-slug', title: '글 ' + id, status: 'published', publishedAt: '2026-01-01', sections: [], ...extra
    });
    await writePosts([
        post('published'), post('draft', { status: 'draft' }), post('trash', { deletedAt: '2026-01-02T00:00:00Z' }),
        post('later', { status: 'scheduled', scheduledAt: '2099-01-02T00:00:00Z' }),
        post('past', { status: 'scheduled', scheduledAt: '2000-01-02T00:00:00Z' }), post('empty')
    ]);
    await writeComments([
        makeComment('a', 'published'), makeComment('b', 'draft'), makeComment('c', 'trash'),
        makeComment('d', 'missing'), makeComment('e', 'later'), makeComment('f', 'past'),
        makeComment('g', 'published', { hiddenAt: '' }), makeComment('h', 'draft', { hiddenAt: '2026-01-04T00:00:00Z' }),
        makeComment('i', 'trash', { hiddenAt: '2026-01-04T00:00:00Z' })
    ]);
    const all = await getPage(cookies, {});
    assert.deepEqual(all.counts, { all: 9, public: 2, hidden: 3, private: 3, trashed: 1, deleted: 0 });
    assert.deepEqual(all.posts.map(item => item.id).sort(), ['draft', 'later', 'missing', 'past', 'published', 'trash']);
    assert.ok(all.posts.every(item => Object.keys(item).sort().join(',') === 'id,title'));
    assert.equal(all.comments.find(item => item.id === 'a').post.slug, 'published-slug');
    assert.equal(all.comments.find(item => item.id === 'd').post.slug, undefined);
    assert.equal(all.comments.find(item => item.id === 'd').post.status, 'missing');
    assert.equal(all.comments.find(item => item.id === 'g').post.publicVisible, true);
    for (const [visibility, expected] of Object.entries({
        public: ['a', 'f'], hidden: ['g', 'h', 'i'], private: ['b', 'd', 'e'], trashed: ['c'],
        visible: ['a', 'b', 'c', 'd', 'e', 'f']
    })) {
        const page = await getPage(cookies, { visibility });
        assert.deepEqual(ids(page), expected);
        assert.equal(page.total, expected.length);
        assert.deepEqual(page.counts, all.counts);
        assert.deepEqual(page.posts, all.posts);
    }
    const selected = await getPage(cookies, { postId: 'draft', visibility: 'private' });
    assert.deepEqual(selected.counts, { all: 2, public: 0, hidden: 1, private: 1, trashed: 0, deleted: 0 });
    assert.deepEqual(ids(selected), ['b']);
    assert.deepEqual((await getPage(cookies, { postId: 'missing' })).posts, all.posts);
});

test('moderation searches title, author and content before paging and counting', async () => {
    const cookies = await login();
    await writeComments([
        makeComment('a', 'post', { author: 'Hello Code' }),
        makeComment('b', 'post', { content: 'Hello\nCode', hiddenAt: '' }),
        makeComment('c', 'post', { content: '상관없는 댓글' }),
        makeComment('d', 'missing', { content: 'hello code' })
    ]);
    const page = await getPage(cookies, { q: ' HELLO    code ', postId: 'post', visibility: 'hidden', pageSize: 1 });
    assert.deepEqual(ids(page), ['b']);
    assert.deepEqual(page.counts, { all: 2, public: 1, hidden: 1, private: 0, trashed: 0, deleted: 0 });
    assert.equal(page.posts.length, 2);
    assert.deepEqual(ids(await getPage(cookies, { q: '대상 글'.normalize('NFD') })), ['a', 'b', 'c']);
    assert.equal((await getPage(cookies, { q: 'private-field' })).total, 0);
});

test('moderation dates include both ends of a site day across daylight saving and validate filters', async () => {
    const cookies = await login();
    // 8 March 2026 in New York runs from 05:00 UTC to 04:00 UTC the following day.
    await writeComments([
        makeComment('a', 'post', { createdAt: '2026-03-08T04:59:59.999Z' }),
        makeComment('b', 'post', { createdAt: '2026-03-08T05:00:00Z' }),
        makeComment('c', 'post', { createdAt: '2026-03-09T03:59:59.999Z' }),
        makeComment('d', 'post', { createdAt: '2026-03-09T04:00:00Z' })
    ]);
    const day = '2026-03-08';
    const page = await getPage(cookies, { from: day, to: day });
    assert.deepEqual(ids(page), ['c', 'b']);
    assert.equal(page.counts.public, 2);
    assert.deepEqual(ids(await getPage(cookies, { from: day })), ['d', 'c', 'b']);
    assert.deepEqual(ids(await getPage(cookies, { to: day })), ['c', 'b', 'a']);
    for (const query of [
        'sort=other', 'q=a&q=b', 'postId=a&postId=b', 'focusId=a&focusId=b', 'from=2026-02-29',
        'to=2026-05-32', 'from=2026-03-09&to=2026-03-08', 'from=2026-3-01', 'to=',
        'to=2026-01-02T00:00:00Z', 'q=' + 'x'.repeat(121)
    ]) {
        await request(app).get('/api/comments/moderation?' + query).set('Cookie', cookies).expect(400);
    }
});

test('focusId follows the filtered sort order, with stable ties and a requested-page fallback', async () => {
    const cookies = await login();
    await writeComments([
        makeComment('c', 'post', { createdAt: '2026-01-03T21:00:00+09:00' }),
        makeComment('b', 'post'), makeComment('a', 'post', { createdAt: '2026-01-03T18:00:00+09:00' }),
        makeComment('d', 'post', { createdAt: '2026-01-04T00:00:00Z', hiddenAt: '' })
    ]);
    const options = { visibility: 'public', pageSize: 2, sort: 'oldest' };
    const focused = await getPage(cookies, { ...options, focusId: 'c' });
    assert.equal(focused.page, 2);
    assert.equal(focused.hasMore, false);
    assert.deepEqual(ids(focused), ['c']);
    assert.deepEqual(ids(await getPage(cookies, { ...options, focusId: 'b', page: 2 })), ['a', 'b']);
    assert.deepEqual(ids(await getPage(cookies, { ...options, sort: 'newest', focusId: 'c' })), ['b', 'c']);
    for (const focusId of ['missing', 'd']) {
        assert.deepEqual(ids(await getPage(cookies, { ...options, page: 2, focusId })), ['c']);
    }
    assert.equal((await getPage(cookies, {})).pageSize, 20);
    assert.equal((await getPage(cookies, { pageSize: 100 })).pageSize, 50);
});

test('comment trash is separate from post trash and restores each original visibility', async () => {
    const cookies = await login();
    const original = await readComments();
    const { comments } = await getPage(cookies, {});
    for (const comment of comments) {
        await patchComment(cookies, comment, { action: 'restore' }).expect(409);
        await patchComment(cookies, comment, { action: 'trash', hidden: true }).expect(400);
        await patchComment(cookies, comment, { action: 'unknown' }).expect(400);
        const deleted = (await patchComment(cookies, comment, { action: 'trash' }).expect(200)).body.comment;
        assert.equal(deleted.moderation.hidden, comment.moderation.hidden);
        assert.equal(deleted.moderation.deletedAt, deleted.moderation.version);
        assert.ok(Date.parse(deleted.moderation.deletedAt) > Date.parse(comment.moderation.version));
        await patchComment(cookies, deleted, { action: 'trash' }).expect(409);
        await patchComment(cookies, deleted, { hidden: false }).expect(409);
        await patchComment(cookies, comment, { action: 'restore' }).expect(409);
    }
    // Older readers only look for hiddenAt; rollback must not make trashed content visible.
    assert.ok((await readComments()).every(comment => Object.hasOwn(comment, 'hiddenAt')));
    for (const visibility of ['all', 'public', 'hidden', 'private', 'trashed', 'visible']) {
        const page = await getPage(cookies, { visibility });
        assert.deepEqual(page.comments, []);
        assert.equal(page.total, 0);
        assert.deepEqual(page.counts, { all: 0, public: 0, hidden: 0, private: 0, trashed: 0, deleted: 2 });
    }
    assert.deepEqual((await request(app).get('/api/comments?postId=post').expect(200)).body.comments, []);
    const trash = await getPage(cookies, { visibility: 'deleted' });
    assert.deepEqual(ids(trash), ['two', 'one']);
    assert.equal(JSON.stringify(trash).includes('password'), false);
    const filtered = await getPage(cookies, { visibility: 'deleted', q: '공개', postId: 'post' });
    assert.deepEqual(ids(filtered), ['one']);
    assert.equal(filtered.counts.deleted, 1);
    for (const item of trash.comments) {
        const restored = (await patchComment(cookies, item, { action: 'restore' }).expect(200)).body.comment;
        assert.equal(restored.moderation.hidden, item.moderation.hidden);
        assert.equal(restored.moderation.deletedAt, undefined);
        assert.ok(Date.parse(restored.moderation.version) > Date.parse(item.moderation.version));
    }
    const restored = await readComments();
    restored.forEach(comment => delete comment.updatedAt);
    assert.deepEqual(restored, original);
    assert.deepEqual(ids((await request(app).get('/api/comments?postId=post').expect(200)).body), ['one']);
});

test('deletedAt alone excludes a comment from public reads and the regular admin list', async () => {
    const cookies = await login();
    await writeComments([makeComment('trashed', 'post', { deletedAt: '2026-02-03T03:00:00Z' })]);
    assert.equal((await getPage(cookies, {})).total, 0);
    assert.deepEqual(ids(await getPage(cookies, { visibility: 'deleted' })), ['trashed']);
    assert.deepEqual((await request(app).get('/api/comments?postId=post').expect(200)).body.comments, []);
});

test('bulk hiding reports partial conflicts, skips unchanged comments and permits only version-matched undo', async () => {
    const cookies = await login();
    await writeComments([
        makeComment('a', 'post'), makeComment('b', 'post', { hiddenAt: '' }),
        makeComment('c', 'post'), makeComment('d', 'post'), makeComment('e', 'post')
    ]);
    const [a, b, c, d, e] = (await getPage(cookies, {})).comments;
    const deleted = (await patchComment(cookies, d, { action: 'trash' }).expect(200)).body.comment;
    const items = [select(a), select(b), { id: c.id, expectedVersion: 'stale' }, select(deleted),
        { id: 'gone', expectedVersion: 'old' }, select(e)];
    const response = await bulk(cookies, { hidden: true, items }).expect(200);
    assert.equal(response.headers['cache-control'], 'no-store');
    const { results } = response.body;
    assert.deepEqual(results.map(row => row.id), items.map(row => row.id));
    assert.deepEqual(results.map(row => row.status), ['changed', 'unchanged', 'failed', 'failed', 'failed', 'changed']);
    assert.equal(results[1].version, b.moderation.version);
    assert.ok(results.slice(2, 5).every(row => row.message && !row.version));
    assert.equal(JSON.stringify(results).includes('private-field'), false);
    assert.deepEqual(ids(await getPage(cookies, { visibility: 'hidden' })), ['a', 'b', 'e']);
    assert.deepEqual(ids((await request(app).get('/api/comments?postId=post').expect(200)).body), ['c']);

    const hidden = (await getPage(cookies, { visibility: 'hidden' })).comments.find(item => item.id === e.id);
    const exposed = (await patchComment(cookies, hidden, { hidden: false }).expect(200)).body.comment;
    await patchComment(cookies, exposed, { hidden: true }).expect(200);
    const undo = results.filter(row => row.status === 'changed').map(row => ({ id: row.id, expectedVersion: row.version }));
    const undone = await bulk(cookies, { hidden: false, items: undo }).expect(200);
    assert.deepEqual(undone.body.results.map(row => row.status), ['changed', 'failed']);
    assert.deepEqual(ids(await getPage(cookies, { visibility: 'hidden' })), ['b', 'e']);
    assert.deepEqual(ids(await getPage(cookies, { visibility: 'deleted' })), ['d']);
});

test('bulk validation rejects malformed or duplicate batches before changing anything and accepts 50 comments', async () => {
    const cookies = await login();
    const original = Array.from({ length: 50 }, (_, id) => makeComment(String(id), 'post'));
    await writeComments(original);
    const items = (await getPage(cookies, { pageSize: 50 })).comments.map(select);
    for (const body of [
        {}, { items }, { hidden: 'true', items }, { hidden: true, action: 'trash', items },
        { hidden: true, items: [] }, { hidden: true, items: [items[0], null] },
        { hidden: true, items: [items[0], { id: 'bad' }] },
        { hidden: true, items: [items[0], items[0]] },
        { hidden: true, items: [...items, { id: 'extra', expectedVersion: 'future' }] }
    ]) await bulk(cookies, body).expect(400);
    assert.deepEqual(await readComments(), original);
    const body = { hidden: true, items };
    const both = await Promise.all([bulk(cookies, body).expect(200), bulk(cookies, body).expect(200)]);
    const outcomes = both.map(result => result.body.results.map(item => item.status));
    assert.ok(outcomes.some(group => group.length === 50 && group.every(status => status === 'changed')));
    assert.ok(outcomes.some(group => group.length === 50 && group.every(status => status === 'failed')));
    assert.equal((await getPage(cookies, { visibility: 'hidden' })).total, 50);
});
