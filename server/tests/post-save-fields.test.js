import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { PAST_SCHEDULE_MESSAGE } from '../../src/utils/postStatus.ts';

const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'hamlog-save-fields-'));
process.env.HAMLOG_DATA_DIR = path.join(fixtureRoot, 'data');
process.env.HAMLOG_UPLOAD_DIR = path.join(fixtureRoot, 'uploads');
process.env.JWT_SECRET ||= 'save-fields-test-secret';
process.env.ADMIN_PASSWORD ||= 'save-fields-test-password';
const { default: app } = await import('../app.js');
const { initializeDatabase } = await import('../services/db.js');
const { readPosts } = await import('../models/postModel.js');
const { readPostRevisions, writePostRevisions } = await import('../models/revisionModel.js');
const { writePosts } = await import('../models/postModel.js');
const { toSiteDateKey } = await import('../config/timeZone.js');
const { buildRevisionRestoreInput, normalizePostData } = await import('../utils/postHelpers.js');
const { restorePostRevisionService } = await import('../services/postService.js');

beforeEach(async () => {
  await rm(process.env.HAMLOG_DATA_DIR, { recursive: true, force: true });
  await rm(process.env.HAMLOG_UPLOAD_DIR, { recursive: true, force: true });
  await initializeDatabase();
});
after(() => rm(fixtureRoot, { recursive: true, force: true }));

const trusted = builder => builder.set('Origin', 'http://hamlog.test').set('Host', 'hamlog.test');
const login = async () => (await request(app).post('/api/auth/login').send({ password: process.env.ADMIN_PASSWORD }).expect(200)).headers['set-cookie'];
const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '본문' }] }] };
const create = async (cookies, patch = {}) => (await trusted(request(app).post('/api/posts').set('Cookie', cookies)).send({
  title: '필드 저장 검증', slug: 'save-fields', summary: '요약', category: '테스트', status: 'published',
  publishedAt: '2026-01-01', tags: [], contentJson: body, ...patch
}).expect(201)).body;
const update = (cookies, post, patch) => trusted(request(app).put(`/api/posts/${post.id}`).set('Cookie', cookies))
  .send({ ...post, ...patch, expectedUpdatedAt: post.updatedAt });
const stored = async id => (await readPosts()).find(post => post.id === id);

test('an editor save clears the cover image, series and SEO fields it sends empty', async () => {
  const cookies = await login();
  const post = await create(cookies, {
    cover: '/uploads/cover.webp',
    series: '시리즈',
    seo: { title: '검색 제목', description: '검색 설명', ogImage: '/uploads/og.webp', canonicalUrl: 'https://example.com/a', keywords: ['키워드'] }
  });
  assert.equal(post.cover, '/uploads/cover.webp');

  const saved = (await update(cookies, post, { cover: '', series: '', seo: {} }).expect(200)).body;
  assert.equal(saved.cover, undefined);
  assert.equal(saved.series, undefined);
  assert.equal(saved.seo, undefined);
  const persisted = await stored(post.id);
  assert.equal(persisted.cover, undefined);
  assert.equal(persisted.series, undefined);
  assert.equal(persisted.seo, undefined);
});

test('null clears optional text fields instead of storing the word null', async () => {
  const cookies = await login();
  const post = await create(cookies, { cover: '/uploads/cover.webp', series: '시리즈' });

  const saved = (await update(cookies, post, { cover: null, series: null, summary: null, seo: null }).expect(200)).body;
  assert.equal(saved.cover, undefined);
  assert.equal(saved.series, undefined);
  assert.equal(saved.summary, '');
  assert.equal(saved.seo, undefined);
});

test('omitted fields keep their saved values for partial API updates', async () => {
  const cookies = await login();
  const post = await create(cookies, { cover: '/uploads/cover.webp', seo: { title: '검색 제목' } });
  const withoutOptional = { ...post };
  delete withoutOptional.cover;
  delete withoutOptional.seo;

  const saved = (await trusted(request(app).put(`/api/posts/${post.id}`).set('Cookie', cookies))
    .send({ ...withoutOptional, expectedUpdatedAt: post.updatedAt }).expect(200)).body;
  assert.equal(saved.cover, '/uploads/cover.webp');
  assert.deepEqual(saved.seo, { title: '검색 제목' });
});

test('post dates follow the site calendar day, not the UTC day', async () => {
  const cookies = await login();
  // 08:30 in Seoul is still the previous day in UTC.
  const scheduledAt = '2099-03-02T08:30:00+09:00';
  const scheduled = await create(cookies, { slug: 'morning-schedule', status: 'scheduled', scheduledAt, publishedAt: '2099-03-01' });
  assert.equal(scheduled.scheduledAt, '2099-03-01T23:30:00.000Z');
  assert.equal(scheduled.publishedAt, '2099-03-02');

  const undated = (await trusted(request(app).post('/api/posts').set('Cookie', cookies))
    .send({ title: '날짜 없이 만든 글', slug: 'no-date', summary: '', status: 'draft', tags: [] }).expect(201)).body;
  const seoulToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  assert.equal(undated.publishedAt, seoulToday);
});

test('restoring a revision clears values the revision did not have', async () => {
  const cookies = await login();
  const post = await create(cookies);
  const [created] = await readPostRevisions(post.id);
  const changed = (await update(cookies, post, {
    cover: '/uploads/cover.webp',
    series: '시리즈',
    scheduledAt: '',
    seo: { title: '나중에 넣은 검색 제목' },
    contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '바뀐 본문' }] }] }
  }).expect(200)).body;

  const restored = (await trusted(request(app)
    .post(`/api/posts/${post.id}/revisions/${created.id}/restore`)
    .set('Cookie', cookies))
    .send({ expectedUpdatedAt: changed.updatedAt })
    .expect(200)).body;

  assert.equal(restored.cover, undefined);
  assert.equal(restored.series, undefined);
  assert.equal(restored.seo, undefined);
  assert.deepEqual(restored.contentJson, body);
  const persisted = await stored(post.id);
  assert.equal(persisted.cover, undefined);
  assert.equal(persisted.seo, undefined);
  assert.match(persisted.contentHtml, /본문/);
  assert.doesNotMatch(persisted.contentHtml, /바뀐 본문/);
});

test('a new or changed schedule must be in the future', async () => {
  const cookies = await login();
  const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const rejected = await trusted(request(app).post('/api/posts').set('Cookie', cookies)).send({
    title: '지난 예약', slug: 'past-schedule', summary: '', status: 'scheduled', scheduledAt: past, tags: [], contentJson: body
  });
  assert.equal(rejected.status, 400);
  // The publish sheet shows it as is: the same sentence as the editor's own check.
  assert.equal(rejected.body.message, PAST_SCHEDULE_MESSAGE);
  assert.equal((await readPosts()).length, 0);

  const draft = await create(cookies, { slug: 'draft-to-past', status: 'draft' });
  await update(cookies, draft, { status: 'scheduled', scheduledAt: past }).expect(400);
  assert.equal((await stored(draft.id)).status, 'draft');

  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const scheduled = (await update(cookies, draft, { status: 'scheduled', scheduledAt: future }).expect(200)).body;
  assert.equal(scheduled.status, 'scheduled');
});

test('a scheduled post that already went public keeps its schedule on later edits', async () => {
  const cookies = await login();
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const post = await create(cookies, { slug: 'went-public', status: 'scheduled', scheduledAt: future });
  // Let the schedule pass: the post is public now. Seconds are kept on purpose.
  const passed = '2026-01-05T03:04:05.678Z';
  const { writePosts } = await import('../models/postModel.js');
  await writePosts((await readPosts()).map(item => item.id === post.id ? { ...item, scheduledAt: passed } : item));
  const current = await stored(post.id);

  // The editor resends the schedule rounded down to the minute.
  const edited = (await update(cookies, current, { title: '공개 뒤 수정', scheduledAt: '2026-01-05T03:04:00.000Z' }).expect(200)).body;
  assert.equal(edited.title, '공개 뒤 수정');
  assert.equal(edited.status, 'scheduled');

  const moved = await update(cookies, edited, { scheduledAt: '2026-01-04T03:04:00.000Z' });
  assert.equal(moved.status, 400);
  assert.equal(moved.body.message, PAST_SCHEDULE_MESSAGE);

  const published = (await update(cookies, edited, { status: 'published', scheduledAt: '' }).expect(200)).body;
  assert.equal(published.status, 'published');
});

const restore = (cookies, postId, revisionId, current) => trusted(request(app)
  .post(`/api/posts/${postId}/revisions/${revisionId}/restore`)
  .set('Cookie', cookies))
  .send({ expectedUpdatedAt: current.updatedAt });

// A post scheduled ahead whose time then passed: it went public on schedule.
const createPassedSchedule = async (cookies, slug) => {
  const post = await create(cookies, {
    slug, status: 'scheduled', scheduledAt: new Date(Date.now() + 60 * 60 * 1000).toISOString()
  });
  const passed = '2026-01-05T03:04:00.000Z';
  await writePosts((await readPosts()).map(item => item.id === post.id ? { ...item, scheduledAt: passed } : item));
  const revisions = await readPostRevisions(post.id);
  await writePostRevisions(post.id, revisions.map(revision => ({
    ...revision, snapshot: { ...revision.snapshot, scheduledAt: passed }
  })));
  return { post: await stored(post.id), revision: revisions.at(-1), passed };
};
const changedBody = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '바뀐 본문' }] }] };

test('restoring a revision whose schedule has passed keeps the current publishing state', async () => {
  const cookies = await login();
  const later = new Date(Date.now() + 24 * 60 * 60 * 1000);
  later.setUTCSeconds(0, 0);
  const cases = [
    ['now-public', { status: 'published', scheduledAt: '' }],
    ['now-draft', { status: 'draft', scheduledAt: '' }],
    ['moved-ahead', { status: 'scheduled', scheduledAt: later.toISOString() }]
  ];
  for (const [slug, publishing] of cases) {
    const { post, revision } = await createPassedSchedule(cookies, slug);
    const changed = (await update(cookies, post, { ...publishing, title: '바뀐 제목', contentJson: changedBody }).expect(200)).body;

    // Applying the passed schedule would make a draft or a later schedule public at once.
    const restored = (await restore(cookies, post.id, revision.id, changed).expect(200)).body;
    assert.equal(restored.title, '필드 저장 검증', slug);
    assert.deepEqual(restored.contentJson, body, slug);
    assert.equal(restored.status, changed.status, slug);
    assert.equal(restored.scheduledAt, changed.scheduledAt, slug);
    assert.equal(restored.publishedAt, changed.publishedAt, slug);
    const listed = (await request(app).get(`/api/posts/${encodeURIComponent(slug)}`)).status;
    assert.equal(listed, changed.status === 'published' ? 200 : 404, `${slug} visibility`);
  }
});

test('restoring a revision with the schedule the post still has keeps that schedule', async () => {
  const cookies = await login();
  const { post, revision, passed } = await createPassedSchedule(cookies, 'still-live');
  const changed = (await update(cookies, post, { title: '바뀐 제목', scheduledAt: passed }).expect(200)).body;

  const restored = (await restore(cookies, post.id, revision.id, changed).expect(200)).body;
  assert.equal(restored.title, '필드 저장 검증');
  assert.equal(restored.status, 'scheduled');
  assert.equal(restored.scheduledAt, passed);

  const [summary] = (await trusted(request(app).get(`/api/posts/${post.id}/revisions`).set('Cookie', cookies)).expect(200)).body
    .filter(item => item.id === revision.id);
  assert.equal(summary.scheduledAt, passed);
});

test('restoring a pre-editor revision brings back its sections as the body', async () => {
  const cookies = await login();
  const sections = [
    { type: 'heading', content: '옛 제목 <h1>' },
    { type: 'paragraph', content: '옛 본문' },
    { type: 'list', content: ['하나', '둘'] }
  ];
  const created = (await trusted(request(app).post('/api/posts').set('Cookie', cookies)).send({
    title: '옛 글', slug: 'legacy-sections', summary: '요약', category: '테스트', status: 'published',
    publishedAt: '2026-01-01', tags: [], sections
  }).expect(201)).body;
  const [revision] = await readPostRevisions(created.id);
  const changed = (await update(cookies, created, { contentJson: changedBody, sections: [] }).expect(200)).body;

  const restored = (await restore(cookies, created.id, revision.id, changed).expect(200)).body;
  assert.match(restored.contentHtml, /옛 본문/);
  assert.match(restored.contentHtml, /옛 제목 &lt;h1&gt;/);
  assert.match(restored.contentHtml, /<li><p>하나<\/p><\/li>/);
  assert.doesNotMatch(restored.contentHtml, /바뀐 본문/);
  const publicPost = (await request(app).get('/api/posts/legacy-sections').expect(200)).body;
  assert.match(publicPost.contentHtml ?? publicPost.post?.contentHtml ?? '', /옛 본문/);
});

test('null post date and SEO fields do not store the word null', async () => {
  const cookies = await login();
  const post = await create(cookies, { seo: { title: '검색 제목', keywords: ['키워드'] } });

  const saved = (await update(cookies, post, {
    publishedAt: null,
    seo: { title: null, description: null, ogImage: null, canonicalUrl: null, keywords: null }
  }).expect(200)).body;
  assert.equal(saved.publishedAt, toSiteDateKey());
  assert.equal(saved.seo, undefined);

  const listed = (await update(cookies, saved, { seo: { keywords: [null, ' 남는 키워드 '] } }).expect(200)).body;
  assert.deepEqual(listed.seo, { keywords: ['남는 키워드'] });
});

test('null tags and list items do not store the word null', async () => {
  const cookies = await login();
  const post = await create(cookies);
  const tagged = (await update(cookies, post, { tags: [null, ' 태그 '] }).expect(200)).body;
  assert.deepEqual(tagged.tags, ['태그']);

  const listed = (await update(cookies, tagged, { sections: [{ type: 'list', content: [null, '항목'] }] }).expect(200)).body;
  assert.deepEqual((await stored(listed.id)).sections, [{ type: 'list', content: ['항목'] }]);
});

test('restoring a passed schedule onto a scheduled post without a valid time keeps it private', async () => {
  const cookies = await login();
  const { post, revision } = await createPassedSchedule(cookies, 'broken-schedule');
  // Broken data a save never writes: scheduled, but the time is unreadable.
  await writePosts((await readPosts()).map(item => item.id === post.id ? { ...item, scheduledAt: 'not-a-date' } : item));
  const current = await stored(post.id);
  assert.equal(current.status, 'scheduled');

  const restored = (await restore(cookies, post.id, revision.id, current).expect(200)).body;
  assert.equal(restored.status, 'draft');
  assert.equal(restored.scheduledAt, undefined);
  assert.equal((await request(app).get('/api/posts/broken-schedule')).status, 404);
});

test('a restore checks the schedule against one moment', () => {
  const scheduledAt = '2026-01-05T03:04:00.000Z';
  const snapshot = {
    slug: 'one-moment', title: '한 시점', summary: '요약', category: '테스트', tags: [],
    contentJson: body, status: 'scheduled', scheduledAt, publishedAt: '2026-01-05'
  };
  const existing = { id: 'post-1', slug: 'one-moment', title: '한 시점', status: 'draft', contentJson: body, publishedAt: '2026-01-01' };
  // The request ran a second before the schedule: it still lay ahead then.
  const now = Date.parse(scheduledAt) - 1000;

  const { input, keptPublishing } = buildRevisionRestoreInput(snapshot, existing, now);
  assert.equal(keptPublishing, false);
  const { error, data } = normalizePostData(input, existing, { now });
  assert.equal(error, null);
  assert.equal(data.status, 'scheduled');
  assert.equal(data.scheduledAt, scheduledAt);
});


test('a restore reads the clock once for both schedule checks', async () => {
  const cookies = await login();
  const { post, revision, passed } = await createPassedSchedule(cookies, 'one-reading');
  const draft = (await update(cookies, post, { status: 'draft', scheduledAt: '' }).expect(200)).body;

  // The system clock is past the schedule; only the restore's own reading is a
  // second before it. A check that reads the time again, by any means, sees it passed.
  const schedule = Date.parse(passed);
  const readings = [];
  const clock = () => {
    readings.push(readings.length === 0 ? schedule - 1000 : schedule + 1000);
    return readings.at(-1);
  };
  const result = await restorePostRevisionService(post.id, revision.id, { expectedUpdatedAt: draft.updatedAt }, { clock });
  assert.equal(result.success, true, result.error);
  assert.equal(readings.length, 1);
  assert.equal(result.data.status, 'scheduled');
  assert.equal(result.data.scheduledAt, passed);
});

test('an outdated profile cannot overwrite newer fields', async () => {
  const cookies = await login();
  const read = async () => (await request(app).get('/api/profile').set('Cookie', cookies).expect(200)).body;
  const before = await read();
  const put = patch => trusted(request(app).put('/api/profile').set('Cookie', cookies))
    .set('If-Match', JSON.stringify(before.version)).send({ ...before.profile, ...patch });
  const saved = (await put({ title: '변경한 제목' }).expect(200)).body;
  assert.notEqual(saved.version, before.version);
  await put({ name: '늦은 저장' }).expect(412);
  assert.equal((await read()).profile.title, '변경한 제목');
  assert.equal((await read()).version, saved.version);
});

test('series order and creation time survive partial edits and stale trash requests are refused', async () => {
  const cookies = await login();
  const post = await create(cookies, { series: '테스트', seriesOrder: 2 });
  const endpoint = '/api/posts/' + post.id;
  const saved = (await trusted(request(app).put(endpoint).set('Cookie', cookies))
    .send({ category: '새 분류', expectedUpdatedAt: post.updatedAt }).expect(200)).body;
  assert.ok(post.createdAt);
  assert.equal(saved.createdAt, post.createdAt);
  assert.equal(saved.seriesOrder, 2);
  const trash = token => trusted(request(app).delete(endpoint).set('Cookie', cookies))
    .set('If-Match', JSON.stringify(token));
  await trash(post.updatedAt).expect(412);
  assert.equal((await stored(post.id)).deletedAt, undefined);
  await trash(saved.updatedAt).expect(204);
});

test('working revisions stay private across reads, conflict, discard and explicit publication', async () => {
  const cookies = await login();
  const live = await create(cookies);
  const put = (version, patch) => trusted(request(app).put('/api/posts/' + live.id).set('Cookie', cookies))
    .send({ ...patch, expectedUpdatedAt: version });
  const patch = { editAction: 'save', title: '숨겨진 수정 중 제목', slug: 'private-changes', summary: '비공개 요약',
    contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '비공개수정문장' }] }] } };
  const edited = (await put(live.updatedAt, patch).expect(200)).body;
  assert.notEqual(live.updatedAt, edited.updatedAt);
  assert.equal(edited.editDraft.title, patch.title);
  assert.equal(edited.title, live.title);
  assert.equal((await stored(live.id)).updatedAt, live.updatedAt);
  const admin = (await request(app).get('/api/posts').set('Cookie', cookies)).body.posts.find(post => post.id === live.id);
  assert.deepEqual(admin, edited);
  for (const path of ['/api/posts', '/api/posts?summary=true', '/api/posts/save-fields', '/rss.xml', '/sitemap.xml', '/api/search?q=private-changes']) {
    const response = await request(app).get(path).expect(200);
    assert.doesNotMatch(response.text, /private-changes|비공개수정문장|비공개 요약|숨겨진 수정 중 제목/);
  }
  await request(app).get('/api/posts/private-changes').expect(404);
  await put(live.updatedAt, patch).expect(409);
  await put(edited.updatedAt, { category: '다른 분류' }).expect(409);
  const discarded = (await put(edited.updatedAt, { editAction: 'discard' }).expect(200)).body;
  assert.equal(discarded.editDraft, undefined);
  await put(edited.updatedAt, patch).expect(409);
  const next = (await put(discarded.updatedAt, patch).expect(200)).body;
  const published = (await put(next.updatedAt, { ...patch, editAction: 'apply', status: 'published' }).expect(200)).body;
  assert.equal(published.editDraft, undefined);
  assert.equal(published.title, patch.title);
  const read = (await request(app).get('/api/posts/private-changes').expect(200)).body;
  assert.equal(read.title, patch.title);
  assert.equal(read.editDraft, undefined);
});

test('a scheduled post keeps its date and public content while private edits are in progress', async () => {
  const cookies = await login();
  const scheduledAt = new Date(Date.now() + 86400000).toISOString();
  const post = await create(cookies, { status: 'scheduled', scheduledAt });
  const { body: edited } = await update(cookies, post, {
    title: '수정 초안', status: 'published', editAction: 'save'
  }).expect(200);
  assert.equal(edited.status, 'scheduled');
  assert.equal(edited.scheduledAt, scheduledAt);
  assert.equal(edited.editDraft.status, 'draft');
  assert.equal((await stored(post.id)).title, post.title);
  await request(app).get('/api/posts/' + post.slug).expect(404);
  await trusted(request(app).delete('/api/posts/' + post.id).set('Cookie', cookies))
    .set('If-Match', JSON.stringify(post.updatedAt)).expect(412);
});

test('the upload library is private and only includes regular image files', async () => {
  const { writeFile, symlink } = await import('node:fs/promises');
  const root = process.env.HAMLOG_UPLOAD_DIR;
  await writeFile(path.join(root, 'sample.webp'), 'fixture');
  await writeFile(path.join(root, 'hidden.json'), '{}');
  await symlink(path.join(root, 'hidden.json'), path.join(root, 'link.jpg'));
  await request(app).get('/api/uploads').expect(401);
  const result = await request(app).get('/api/uploads').set('Cookie', await login()).expect(200);
  assert.deepEqual(result.body.files.map(item => item.url), ['/uploads/sample.webp']);
  assert.match(result.headers['cache-control'], /no-store/);
});

test('management lists require login, paginate after filtering and keep both article bodies out of summaries', async () => {
  const cookies = await login();
  const url = '/api/posts/manage/list';
  await request(app).get(url).expect(401);
  await request(app).get('/api/posts?editor=missing').expect(401);
  const get = query => request(app).get(url).set('Cookie', cookies).query(query);
  const first = await create(cookies, { title: '기존 제목', tags: ['테스트'], series: '기존 연재' });
  const edit = (await update(cookies, first, {
    editAction: 'save', title: '수정한 제목', series: '새 시리즈', category: '기술',
    tags: ['서버'], contentJson: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '초안의 고유 문장' }] }] }
  }).expect(200)).body;
  for (let i = 1; i <= 11; i++) {
    await create(cookies, { slug: 'entry-' + i, status: 'draft', tags: ['모음'], title: '검색 항목 ' + i, publishedAt: '2026-02-' + String(i).padStart(2, '0') });
  }
  const page = (await get({ tag: '모음', page: 2, size: 10, sort: 'published', q: '검색 항목' }).expect(200)).body;
  assert.equal(page.total, 11);
  assert.deepEqual(page.posts.map(post => post.slug), ['entry-1']);
  assert.equal(page.counts.draft, 11);
  const dated = (await get({ date: 'published', from: '2026-02-03', to: '2026-02-05', tag: '모음' }).expect(200)).body;
  assert.equal(dated.total, 3);
  const filtered = (await get({ status: 'editing', series: '새 시리즈', category: '기술', tag: '서버', q: '고유 문장' }).expect(200)).body;
  assert.equal(filtered.total, 1);
  assert.equal(filtered.posts[0].title, '기존 제목');
  assert.equal(filtered.posts[0].editDraft.title, '수정한 제목');
  assert.doesNotMatch(JSON.stringify(filtered.posts), /contentHtml|contentJson|고유 문장/);
  const selected = (await get({ selection: 1, tag: '모음', size: 10 }).expect(200)).body;
  assert.equal(selected.selection.length, 11);
  const editor = (await request(app).get('/api/posts').query({ editor: first.id }).set('Cookie', cookies).expect(200)).body;
  assert.deepEqual(editor.posts.filter(post => post.contentJson).map(post => post.id), [first.id]);
  const detail = '/api/posts/manage/item/' + first.id;
  await request(app).get(detail).expect(401);
  const full = (await request(app).get(detail).set('Cookie', cookies).expect(200)).body;
  assert.match(full.editDraft.contentHtml, /초안의 고유 문장/);
  assert.equal(full.updatedAt, edit.updatedAt);
  await get({ size: 100000 }).expect(400);
  await get({ from: '2026-02-03', to: '2026-02-01' }).expect(400);
});

for (const editing of [true, false]) {
  test('trash keeps both titles and privately restores the chosen ' + (editing ? 'working copy' : 'original'), async () => {
    const cookies = await login();
    const original = await create(cookies);
    const edited = (await update(cookies, original, { editAction: 'save', title: '수정 중인 글', slug: 'new-slug' }).expect(200)).body;
    const endpoint = '/api/posts/' + original.id;
    await trusted(request(app).delete(endpoint).set('Cookie', cookies)).set('If-Match', JSON.stringify(edited.updatedAt)).expect(204);
    const trash = (await request(app).get('/api/posts/trash/list').set('Cookie', cookies).expect(200)).body.posts[0];
    assert.equal(trash.editDraft.title, '수정 중인 글');
    assert.equal(trash.editDraft.contentHtml, undefined);
    const restore = (await trusted(request(app).post(endpoint + '/trash/restore').set('Cookie', cookies))
      .send({ source: editing ? 'editing' : undefined, expectedDeletedAt: trash.deletedAt }).expect(200)).body;
    assert.equal(restore.title, editing ? '수정 중인 글' : original.title);
    assert.equal(restore.slug, original.slug);
    assert.equal(restore.status, 'draft');
    await request(app).get('/api/posts/' + original.slug).expect(404);
  });
}
