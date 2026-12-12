import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { normalizeOrigin } from '../config/security.js';

test('origin normalization trims trailing slashes', () => {
    assert.equal(normalizeOrigin(' https://blog.example/// '), 'https://blog.example');
    assert.equal(normalizeOrigin('https://blog.example'), 'https://blog.example');
    assert.equal(normalizeOrigin('https://blog.example/path/'), 'https://blog.example/path');
    assert.equal(normalizeOrigin('///'), '');
    assert.equal(normalizeOrigin(''), '');
});

test('a hostile Origin header of slashes is normalized in linear time', () => {
    // Every request runs this on its Origin header before any rate limit. The
    // old pattern /\/+$/ took about 180 ms for one 16 KB header like this.
    const hostile = `${'/'.repeat(16_000)}x`;
    const started = performance.now();
    for (let round = 0; round < 20; round += 1) {
        assert.equal(normalizeOrigin(hostile), hostile);
    }
    assert.ok(performance.now() - started < 200, `took ${performance.now() - started} ms`);
});
