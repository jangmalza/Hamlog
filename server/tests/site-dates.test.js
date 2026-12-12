import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import request from 'supertest';

const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'hamlog-site-dates-'));
process.env.HAMLOG_DATA_DIR = path.join(fixtureRoot, 'data');
process.env.HAMLOG_UPLOAD_DIR = path.join(fixtureRoot, 'uploads');
process.env.JWT_SECRET ||= 'site-dates-test-secret';
process.env.ADMIN_PASSWORD ||= 'site-dates-test-password';
delete process.env.ANALYTICS_TIME_ZONE;
const { default: app } = await import('../app.js');
const { initializeDatabase } = await import('../services/db.js');
await initializeDatabase();
after(() => rm(fixtureRoot, { recursive: true, force: true }));

const trusted = builder => builder.set('Origin', 'http://hamlog.test').set('Host', 'hamlog.test');
const login = async () => (await request(app).post('/api/auth/login').send({ password: process.env.ADMIN_PASSWORD }).expect(200)).headers['set-cookie'];
const body = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '새벽에 쓴 글' }] }] };

const readBootstrap = html => JSON.parse(/<script id="hamlog-bootstrap" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);

test('the editor and public pages learn the site time zone', async () => {
    const config = (await request(app).get('/api/auth/config').expect(200)).body;
    assert.deepEqual(config, { mode: 'password', timeZone: 'Asia/Seoul' });

    const home = await request(app).get('/').expect(200);
    assert.equal(readBootstrap(home.text).timeZone, 'Asia/Seoul');
});

test('feeds and structured data date a post from the start of its site day', async () => {
    const cookies = await login();
    // Published at 01:30 on 11 December in Seoul: 16:30 UTC on the 10th.
    await trusted(request(app).post('/api/posts').set('Cookie', cookies)).send({
        title: '새벽 발행', slug: 'early-morning', summary: '새벽에 발행한 글입니다.', category: '테스트',
        status: 'published', publishedAt: '2026-12-11', tags: [], contentJson: body
    }).expect(201);
    const dayStart = '2026-12-11T00:00:00+09:00';
    const realPublish = Date.parse('2026-12-10T16:30:00.000Z');

    const rss = (await request(app).get('/rss.xml').expect(200)).text;
    const pubDate = /<pubDate>([^<]+)<\/pubDate>/.exec(rss)[1];
    assert.equal(pubDate, 'Thu, 10 Dec 2026 15:00:00 GMT');
    // Never later than the real publish time, so feed readers do not hide it.
    assert.ok(Date.parse(pubDate) <= realPublish);

    const page = (await request(app).get('/posts/early-morning').expect(200)).text;
    assert.match(page, new RegExp(`"datePublished":"${dayStart.replace('+', '\\+')}"`));
    assert.match(page, new RegExp(`article:published_time" content="${dayStart.replace('+', '\\+')}"`));
    assert.match(page, new RegExp(`<time datetime="${dayStart.replace('+', '\\+')}">2026-12-11</time>`));
    const bootstrap = readBootstrap(page);
    assert.equal(bootstrap.timeZone, 'Asia/Seoul');
    assert.equal(bootstrap.post.publishedAt, '2026-12-11');
});
