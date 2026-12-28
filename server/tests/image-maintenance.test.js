import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanupPlan, inspectRegistry } from '../../.github/scripts/manifests.mjs';
import { createHash } from 'node:crypto';
import { applyCleanup, inventory, plan, promote, rollbackTarget, storageSummary } from '../../.github/scripts/images.mjs';

const tag = id => 'sha-' + id.toString(16).padStart(7, '0');
const version = (id, tags = [tag(id)]) => ({
  id,
  name: 'sha256:' + id.toString(16).padStart(64, '0'),
  created_at: new Date(Date.UTC(2026, 0, id)).toISOString(),
  metadata: { container: { tags } }
});

test('retention keeps ten newest releases, live, latest, extra tags and untagged manifests', () => {
  const entries = [
    version(2, [tag(2), 'latest']), version(3), version(1, []), version(4, [tag(4), 'pin']),
    version(5), version(6), version(7, ['staging']), version(8, [tag(8), tag(80)]),
    ...Array.from({ length: 10 }, (_, i) => version(i + 9))
  ];
  const result = plan(entries, tag(3));
  assert.deepEqual(result.remove.map(v => v.id), [6, 5]);
  assert.equal(result.current.id, 3);
  assert.equal(result.latest.id, 2);
  assert.deepEqual(plan([version(3, ['latest', tag(3)])], tag(3)).remove, []);
});

test('cleanup refuses absent or ambiguous live/latest tags and incomplete metadata', () => {
  const current = version(1, [tag(1), 'latest']);
  assert.throws(() => plan([current], ''));
  assert.throws(() => plan([current], tag(2)));
  assert.throws(() => plan([version(1)], tag(1)));
  assert.throws(() => plan([current, version(2, ['latest'])], tag(1)));
  assert.throws(() => plan([current, version(2, [tag(1)])], tag(1)));
  assert.throws(() => plan([current, { ...version(2), created_at: 'bad' }], tag(1)));
});

test('inventory follows all pages before planning and rejects inconsistent pages', async () => {
  const versions = Array.from({ length: 108 }, (_, i) => version(i + 1));
  const first = versions.slice(0, 100);
  const entries = await inventory(async path => path.endsWith('page=1') ? first : versions.slice(100));
  assert.deepEqual(entries, versions);
  await assert.rejects(inventory(async path => path.endsWith('page=1') ? first : [first[0]]));
});

test('rollback accepts only known release tags, checks the revision and promotes exactly the selected digest', () => {
  const v = version(15);
  for (const bad of ['', 'latest', 'main', 'sha-fffffff', '../abc', 'abc1234; exit', 'sha-000000f\n']) {
    assert.throws(() => rollbackTarget([v], bad));
  }
  const { target, tag: selected } = rollbackTarget([v], '000000f');
  assert.equal(rollbackTarget([v], selected).target, v);
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return '000000f' + '0'.repeat(33);
  };
  assert.throws(() => promote(target, selected, true, () => '0'.repeat(40)));
  promote(target, selected, false, run);
  assert.deepEqual(calls.map(args => args[0]), ['pull', 'image']);
  promote(target, selected, true, run);
  assert.deepEqual(calls.at(-1), ['buildx', 'imagetools', 'create', '--prefer-index=false',
    '--tag', 'ghcr.io/jangmalza/hamlog:latest', 'ghcr.io/jangmalza/hamlog@' + v.name]);
});

const now = Date.UTC(2026, 11, 28);
const root = version(1, ['latest', tag(1)]);
const untagged = id => version(id, []);
const descriptor = id => ({ digest: version(id).name, size: 100 });
const image = (...layerIds) => ({
  mediaType: 'application/vnd.oci.image.manifest.v1+json',
  schemaVersion: 2,
  config: { ...descriptor(900), mediaType: 'application/vnd.oci.image.config.v1+json' },
  layers: layerIds.map(descriptor)
});
const index = (...ids) => ({
  mediaType: 'application/vnd.oci.image.index.v1+json',
  schemaVersion: 2,
  manifests: ids.map(descriptor)
});
const graph = entries => new Map(Object.entries(entries).map(([id, data]) => [version(Number(id)).name, data]));
function analyze(entries, manifests) {
  return cleanupPlan(entries, plan(entries, tag(1)).remove, graph(manifests), now);
}

test('preserves the entire live, latest, rollback and custom-tag graphs including nested attestations', () => {
  const versions = [version(1), version(2, ['latest', tag(2)]), version(3, ['pinned']),
    ...Array.from({ length: 11 }, (_, i) => version(i + 4)), ...[20, 21, 22, 23, 24, 25, 26, 27].map(untagged)];
  const manifests = Object.fromEntries(versions.map(v => [v.id, image(500)]));
  Object.assign(manifests, {
    1: index(20), 20: index(21), 2: index(22), 3: index(23),
    14: index(24), 25: { ...image(), subject: descriptor(24) },
    4: index(21, 26), 26: image(500, 501), 27: image(500, 501)
  });
  const result = analyze(versions, manifests);
  assert.deepEqual(result.remove.map(v => v.id).sort((a, b) => a - b), [4, 26, 27]);
  assert.ok(result.remove.indexOf(versions[3]) < result.remove.findIndex(v => v.id === 26));
  assert.equal(result.totalBytes, 200);
  assert.equal(result.exclusiveBytes, 100);
});

test('untagged indexes, references and subjects are removed in dependency order', () => {
  const entries = [root, ...[2, 3, 4, 5, 6].map(untagged)];
  const list = index(2, 4);
  list.mediaType = 'application/vnd.docker.distribution.manifest.list.v2+json';
  list.manifests[1].annotations = { 'vnd.docker.reference.digest': version(2).name };
  const result = analyze(entries, {
    1: image(111), 2: image(222), 3: list,
    4: { ...image(333), subject: descriptor(2) },
    5: { ...image(), annotations: { 'vnd.docker.reference.digest': root.name } },
    6: { ...image(), artifactType: 'unknown' }
  });
  assert.deepEqual(result.remove.map(v => v.id), [3, 4, 2]);
});

test('protects recent uploads, recently retagged images and their children for seven days', () => {
  const recent = new Date(now - 6 * 86400000).toISOString();
  const versions = [root, { ...untagged(2), created_at: recent }, untagged(3),
    { ...untagged(4), updated_at: recent }, untagged(5)];
  const result = analyze(versions, { 1: image(), 2: index(3), 3: image(), 4: image(), 5: image() });
  assert.deepEqual(result.remove.map(v => v.id), [5]);
});

test('incomplete or malformed graphs abort the entire plan', () => {
  for (const item of [undefined, index(999), index(2), { ...image(), subject: descriptor(999) },
    { ...image(), mediaType: 'unknown' }, { ...image(), layers: [{}] }, { ...image(), schemaVersion: 1 }]) {
    assert.throws(() => analyze([root, untagged(2)], { 1: image(), 2: item }));
  }
  assert.throws(() => analyze([root, { ...untagged(2), updated_at: 'bad' }], { 1: image(), 2: image() }));
});

test('registry validates the tag inventory and digest of every manifest', async () => {
  const payload = JSON.stringify(image());
  const name = 'sha256:' + createHash('sha256').update(payload).digest('hex');
  const versions = [{ ...root, name }];
  for (const mismatch of ['extra tag', 'wrong digest', 'bad bytes', 'missing', 'none']) {
    const read = async (url, options) => {
      if (url.includes('/token?')) return Response.json({ token: 'pull-only' });
      assert.equal(options.headers.Authorization, 'Bearer pull-only');
      if (url.includes('tags/list')) {
        return Response.json({ tags: ['latest', tag(1), ...(mismatch === 'extra tag' ? ['new'] : [])] });
      }
      if (options.method === 'HEAD') {
        return new Response(null, { headers: { 'docker-content-digest': mismatch === 'wrong digest' ? root.name : name } });
      }
      return new Response(mismatch === 'bad bytes' ? '{}' : payload, { status: mismatch === 'missing' ? 404 : 200 });
    };
    if (mismatch === 'none') assert.deepEqual((await inspectRegistry(versions, read)).get(name), image());
    else await assert.rejects(inspectRegistry(versions, read));
  }
});

test('cleanup checks the full inventory, health and version ID before each delete', async () => {
  const entries = [root, untagged(2), untagged(3), ...Array.from({ length: 11 }, (_, i) => version(i + 4))];
  const manifests = graph(Object.fromEntries(entries.map(v => [v.id, v.id === 4 ? index(2) : image()])));
  for (const scenario of ['new index', 'moved tag', 'new live', 'changed digest', 'added tag', 'changed tag', 'none']) {
    const deleted = [];
    const request = async (path, method) => {
      const remaining = entries.filter(v => !deleted.includes(v.id));
      if (path.startsWith('?')) {
        if (scenario === 'new index') return [...remaining, version(15)];
        if (scenario === 'moved tag') return remaining.map(v => v.id === 2 ? version(2, ['pin']) : v);
        return remaining;
      }
      const id = Number(path.slice(1));
      if (method === 'DELETE') return deleted.push(id);
      const fresh = remaining.find(v => v.id === id);
      if (scenario === 'added tag') return version(id, ['pin', ...fresh.metadata.container.tags]);
      if (scenario === 'changed tag') return version(id, [tag(99)]);
      if (scenario === 'changed digest') return { ...fresh, name: version(15).name };
      return fresh;
    };
    const run = () => applyCleanup(entries, tag(1), manifests, now, {
      request, health: async () => scenario === 'new live' ? tag(2) : tag(1), pause: async () => {},
      inspect: async () => manifests
    });
    if (scenario === 'none') {
      await run();
      assert.deepEqual(deleted, [4, 3, 2]);
    } else {
      await assert.rejects(run);
      assert.deepEqual(deleted, []);
    }
  }
});

test('storage summary distinguishes estimates from measured results and handles zero usage', () => {
  const preview = storageSummary(11696106385, 716170660, true);
  assert.match(preview, /미리보기/);
  assert.match(preview, /예상 확보 용량/);
  assert.match(preview, /11\.696 GB \| 716\.17 MB \| \*\*10\.980 GB\*\* \| 93\.88%/);
  const measured = storageSummary(0, 0);
  assert.match(measured, /정리 후 재조회/);
  assert.doesNotMatch(measured, /예상|NaN|Infinity/);
  assert.match(measured, /0 B \| 0 B \| \*\*0 B\*\* \| 0\.00%/);
});

test('cleanup re-reads remaining manifests and retries stale reads without replaying a deletion', async () => {
  const orphan = untagged(2);
  const entries = [root, orphan];
  const manifests = graph({ 1: image(501, 502), 2: image(502, 503, 503) });
  const { totalBytes, exclusiveBytes } = analyze(entries, { 1: image(501, 502), 2: image(502, 503, 503) });
  assert.equal(totalBytes, 300);
  assert.equal(exclusiveBytes, 100);
  let reads = 0;
  let deletes = 0;
  let inspections = 0;
  const after = await applyCleanup(entries, tag(1), manifests, now, {
    health: async () => tag(1),
    pause: async () => {},
    request: async (path, method) => {
      if (path.startsWith('?')) return ++reads < 3 ? entries : [root];
      assert.equal(path, '/2');
      if (method === 'DELETE') deletes++;
      return orphan;
    },
    inspect: async current => {
      inspections++;
      assert.deepEqual(current, [root]);
      return graph({ 1: image(501, 502) });
    }
  });
  assert.equal(deletes, 1);
  assert.equal(reads, 3);
  assert.equal(inspections, 1);
  assert.equal(after, 200);
  assert.equal(totalBytes - after, exclusiveBytes);
});

test('no-op cleanup still measures usage and does not substitute a prediction on read failure', async () => {
  const manifests = graph({ 1: image(123) });
  const request = async (path, method) => {
    assert.ok(path.startsWith('?'));
    assert.notEqual(method, 'DELETE');
    return [root];
  };
  const options = { request, pause: async () => {}, inspect: async () => manifests };
  assert.equal(await applyCleanup([root], tag(1), manifests, now, options), 100);
  await assert.rejects(applyCleanup([root], tag(1), manifests, now, {
    ...options, inspect: async () => { throw new Error('Registry unavailable'); }
  }), /Registry unavailable/);
});
