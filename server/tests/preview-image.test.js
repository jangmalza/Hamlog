import test from 'node:test';
import assert from 'node:assert/strict';
import axios from 'axios';
import { fetchOpenGraphData } from '../services/previewService.js';

test('a link preview resolves its image against the page and keeps only web images', async (t) => {
    const pages = {
        'https://news.example/a/story': '<meta property="og:image" content="/images/cover.png">',
        'https://news.example/b': '<meta property="og:image" content="//cdn.example.net/x.png">',
        'https://news.example/c/': '<meta name="twitter:image" content="thumb.jpg">',
        'https://news.example/d': '<meta property="og:image" content="javascript:alert(1)">',
        'https://news.example/e': '<meta property="og:image" content="data:image/png;base64,AAAA">',
        'https://news.example/f': '<meta property="og:image" content="https://img.example/full.png">',
        'https://news.example/g': '<title>no image</title>',
        'https://news.example/h': '<meta property="og:image" content="data:image/png;base64,AAAA"><meta name="twitter:image" content="https://img.example/t.png">',
        'https://news.example/i': '<meta property="og:image" content=" "><meta name="twitter:image" content="/t.png">'
    };
    t.mock.method(axios, 'get', async url => ({ data: `<html><head>${pages[url]}</head></html>` }));

    const image = async url => (await fetchOpenGraphData(url)).image;
    // A relative image belongs to the previewed site, not to this blog.
    assert.equal(await image('https://news.example/a/story'), 'https://news.example/images/cover.png');
    assert.equal(await image('https://news.example/b'), 'https://cdn.example.net/x.png');
    assert.equal(await image('https://news.example/c/'), 'https://news.example/c/thumb.jpg');
    assert.equal(await image('https://news.example/d'), '');
    assert.equal(await image('https://news.example/e'), '');
    assert.equal(await image('https://news.example/f'), 'https://img.example/full.png');
    assert.equal(await image('https://news.example/g'), '');
    // An unusable og:image does not hide a usable twitter:image.
    assert.equal(await image('https://news.example/h'), 'https://img.example/t.png');
    assert.equal(await image('https://news.example/i'), 'https://news.example/t.png');
});
