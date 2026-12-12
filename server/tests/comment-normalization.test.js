import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCommentContent } from '../services/commentService.js';

// The previous implementation, kept to prove the linear version is equivalent.
const regexNormalize = (value) => String(value)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

test('comment normalization matches the previous rules on varied input', () => {
    assert.equal(normalizeCommentContent('  안녕 \t\r\n\r\n\r\n\n두 번째 줄  \n끝 \t '), '안녕\n\n두 번째 줄\n끝');
    assert.equal(normalizeCommentContent('공백　\n유지'), '공백　\n유지');

    const alphabet = [' ', '\t', '\n', '\r', 'a', '가', '　', ' '];
    let seed = 7;
    const next = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed;
    };
    for (let round = 0; round < 2000; round += 1) {
        const length = next() % 40;
        const value = Array.from({ length }, () => alphabet[next() % alphabet.length]).join('');
        assert.equal(normalizeCommentContent(value), regexNormalize(value), JSON.stringify(value));
    }
});

test('a long run of spaces without a line break is normalized in linear time', () => {
    // Close to the 32 KB public body limit. The old regex took about 0.7 s here.
    const value = `${' '.repeat(32_000)}x`;
    const started = performance.now();
    assert.equal(normalizeCommentContent(value), 'x');
    assert.equal(normalizeCommentContent(`${'\t '.repeat(16_000)}x\n`), 'x');
    assert.ok(performance.now() - started < 150, `took ${Math.round(performance.now() - started)} ms`);
});
