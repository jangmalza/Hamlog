import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'hamlog-upload-orientation-'));
process.env.HAMLOG_DATA_DIR = path.join(fixtureRoot, 'data');
process.env.HAMLOG_UPLOAD_DIR = path.join(fixtureRoot, 'uploads');
const { processImageUpload } = await import('../services/uploadService.js');
const { uploadDir } = await import('../config/paths.js');
after(() => rm(fixtureRoot, { recursive: true, force: true }));

const toDataUrl = (mime, buffer) => `data:${mime};base64,${buffer.toString('base64')}`;
const frames = colors => Promise.all(colors.map(background => sharp({
    create: { width: 40, height: 30, channels: 4, background }
}).png().toBuffer()));

test('a phone photo with an EXIF orientation is stored upright', async () => {
    // Pixels stored 4000x3000 (landscape) with "rotate 90° clockwise" for display.
    const photo = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#d33' } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer();

    const result = await processImageUpload(toDataUrl('image/jpeg', photo));
    assert.equal(result.success, true, result.error);
    // Portrait, limited to 1200 px wide after orientation.
    assert.equal(result.data.width, 1200);
    assert.equal(result.data.height, 1600);
    const stored = await sharp(path.join(uploadDir, result.data.filename)).metadata();
    assert.equal(stored.width, 1200);
    assert.equal(stored.height, 1600);
    assert.equal(stored.orientation, undefined);
});

test('animated images still upload, keeping every frame', async () => {
    const gif = await sharp(await frames(['#f00', '#0f0', '#00f']), { join: { animated: true } }).gif().toBuffer();
    const gifResult = await processImageUpload(toDataUrl('image/gif', gif));
    assert.equal(gifResult.success, true, gifResult.error);
    const storedGif = await sharp(path.join(uploadDir, gifResult.data.filename), { animated: true }).metadata();
    assert.equal(storedGif.pages, 3);

    // libvips cannot rotate multi-page images; such an upload must not fail.
    const rotatedAnimation = await sharp(await frames(['#f00', '#0f0']), { join: { animated: true } })
        .webp()
        .withMetadata({ orientation: 6 })
        .toBuffer();
    const webpResult = await processImageUpload(toDataUrl('image/webp', rotatedAnimation));
    assert.equal(webpResult.success, true, webpResult.error);
    const storedWebp = await sharp(path.join(uploadDir, webpResult.data.filename), { animated: true }).metadata();
    assert.equal(storedWebp.pages, 2);
});

test('very tall images stay within the WebP size limit', async () => {
    // Stored 17000x1100 and turned upright by its orientation tag: 1100x17000.
    const sideways = await sharp({ create: { width: 17000, height: 1100, channels: 3, background: '#3a3' } })
        .jpeg()
        .withMetadata({ orientation: 6 })
        .toBuffer();
    const rotated = await processImageUpload(toDataUrl('image/jpeg', sideways));
    assert.equal(rotated.success, true, rotated.error);
    assert.equal(rotated.data.height, 16383);
    assert.ok(rotated.data.width < rotated.data.height);

    // A long screenshot without a tag, narrower than the width limit.
    const screenshot = await sharp({ create: { width: 1080, height: 20000, channels: 3, background: '#fff' } })
        .png()
        .toBuffer();
    const tall = await processImageUpload(toDataUrl('image/png', screenshot));
    assert.equal(tall.success, true, tall.error);
    assert.equal(tall.data.height, 16383);
    assert.equal(tall.data.width, 885);
    const stored = await sharp(path.join(uploadDir, tall.data.filename)).metadata();
    assert.equal(stored.height, 16383);
});
