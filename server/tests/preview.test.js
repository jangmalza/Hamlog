import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import app from '../app.js';

const adminPassword = process.env.ADMIN_PASSWORD ?? 'test-password';
const TRUSTED_ORIGIN = 'http://hamlog.test';

const loginAsAdmin = async () => {
    const response = await request(app)
        .post('/api/auth/login')
        .send({ password: adminPassword });

    assert.equal(response.status, 200);
    assert.ok(Array.isArray(response.headers['set-cookie']));

    return response.headers['set-cookie'];
};

const withTrustedOrigin = (requestBuilder, origin = TRUSTED_ORIGIN) => {
    const parsed = new URL(origin);
    return requestBuilder
        .set('Origin', origin)
        .set('Host', parsed.host);
};

test('GET /api/preview should require admin authentication', async () => {
    const response = await request(app).get('/api/preview');

    assert.equal(response.status, 401);
    assert.equal(response.body.message, '인증이 필요합니다.');
});

test('GET /api/preview should require trusted request origin', async () => {
    const cookies = await loginAsAdmin();

    const response = await request(app)
        .get('/api/preview?url=https%3A%2F%2Fexample.com')
        .set('Cookie', cookies);

    assert.equal(response.status, 403);
    assert.equal(response.body.message, '유효하지 않은 요청 출처입니다.');
});

test('GET /api/preview should require url query for trusted admin requests', async () => {
    const cookies = await loginAsAdmin();

    const response = await withTrustedOrigin(
        request(app)
            .get('/api/preview')
            .set('Cookie', cookies)
    );

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'URL is required');
});

test('GET /api/preview should accept trusted referer for same-origin editor fetches', async () => {
    const cookies = await loginAsAdmin();

    const response = await request(app)
        .get('/api/preview')
        .set('Cookie', cookies)
        .set('Referer', `${TRUSTED_ORIGIN}/admin?section=posts`)
        .set('Host', new URL(TRUSTED_ORIGIN).host);

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'URL is required');
});

test('GET /api/preview accepts a browser same-origin fetch without Origin or Referer', async () => {
    // Production sends Referrer-Policy: no-referrer, and same-origin GETs carry no Origin.
    const cookies = await loginAsAdmin();

    const response = await request(app)
        .get('/api/preview')
        .set('Cookie', cookies)
        .set('Sec-Fetch-Site', 'same-origin')
        .set('Sec-Fetch-Mode', 'cors')
        .set('Host', new URL(TRUSTED_ORIGIN).host);

    assert.equal(response.status, 400);
    assert.equal(response.body.error, 'URL is required');
});

test('GET /api/preview refuses same-origin images and frames that only carry fetch metadata', async () => {
    // A link card image or an iframe pointed at the API is not the page's fetch().
    const cookies = await loginAsAdmin();

    for (const mode of ['no-cors', 'navigate', undefined]) {
        const pending = request(app)
            .get('/api/preview?url=https%3A%2F%2Fexample.com')
            .set('Cookie', cookies)
            .set('Sec-Fetch-Site', 'same-origin');
        const response = await (mode ? pending.set('Sec-Fetch-Mode', mode) : pending);
        assert.equal(response.status, 403, String(mode));
    }
});

test('GET /api/preview rejects cross-site fetch metadata and untrusted origins', async () => {
    const cookies = await loginAsAdmin();

    for (const site of ['cross-site', 'same-site', 'none']) {
        const response = await request(app)
            .get('/api/preview?url=https%3A%2F%2Fexample.com')
            .set('Cookie', cookies)
            .set('Sec-Fetch-Site', site)
            .set('Sec-Fetch-Mode', 'cors');
        assert.equal(response.status, 403, site);
    }

    // A present Origin header decides on its own; the metadata cannot override it.
    const spoofed = await request(app)
        .get('/api/preview?url=https%3A%2F%2Fexample.com')
        .set('Cookie', cookies)
        .set('Origin', 'https://attacker.test')
        .set('Sec-Fetch-Site', 'same-origin')
        .set('Sec-Fetch-Mode', 'cors');
    assert.equal(spoofed.status, 403);
});

test('mutating requests still require an Origin or Referer even with same-origin metadata', async () => {
    const cookies = await loginAsAdmin();

    const response = await request(app)
        .post('/api/posts')
        .set('Cookie', cookies)
        .set('Sec-Fetch-Site', 'same-origin')
        .send({ title: 'no origin', slug: 'no-origin', status: 'draft' });

    assert.equal(response.status, 403);
});

test('GET /api/preview should block private network destinations', async () => {
    const cookies = await loginAsAdmin();

    const response = await withTrustedOrigin(
        request(app)
            .get('/api/preview?url=http%3A%2F%2F127.0.0.1%2F')
            .set('Cookie', cookies)
    );

    assert.equal(response.status, 403);
    assert.equal(response.body.error, 'Blocked URL');
});
