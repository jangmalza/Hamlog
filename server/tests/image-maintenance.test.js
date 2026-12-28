import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inventory, plan, promote, removeRelease, rollbackTarget } from '../../.github/scripts/images.mjs';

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

test('cleanup deletes only the rechecked version and stops if it has moved or gained another tag', async () => {
  const candidate = version(7);
  const calls = [];
  await removeRelease(candidate, async (path, method = 'GET') => {
    calls.push([path, method]);
    return candidate;
  });
  assert.deepEqual(calls, [['/7', 'GET'], ['/7', 'DELETE']]);
  for (const changed of [version(7, [tag(7), 'latest']), version(7, []), version(7, [tag(8)]),
    { ...version(7), name: version(8).name }]) {
    let deletes = 0;
    await assert.rejects(removeRelease(candidate, async (_, method) => {
      if (method === 'DELETE') deletes++;
      return changed;
    }));
    assert.equal(deletes, 0);
  }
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
