import { createHash } from 'node:crypto';

const repository = 'jangmalza/hamlog';
const digest = /^sha256:[a-f0-9]{64}$/;
const indexes = ['application/vnd.oci.image.index.v1+json', 'application/vnd.docker.distribution.manifest.list.v2+json'];
const images = ['application/vnd.oci.image.manifest.v1+json', 'application/vnd.docker.distribution.manifest.v2+json'];
const attestation = 'application/vnd.docker.attestation.manifest.v1+json';
const grace = 7 * 24 * 60 * 60 * 1000;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

// Only request public manifest metadata. Never forward the package deletion
// credential to the registry or follow a URL supplied by an image.
export async function inspectRegistry(versions, request = fetch) {
  const tokenResponse = await request(`https://ghcr.io/token?service=ghcr.io&scope=repository:${repository}:pull`,
    { redirect: 'error', signal: AbortSignal.timeout(20000) });
  check(tokenResponse.ok, 'Cannot obtain GHCR pull token');
  const { token } = await tokenResponse.json();
  check(typeof token === 'string' && token, 'Missing registry token');
  const get = async (path, method = 'GET') => {
    const res = await request(`https://ghcr.io/v2/${repository}/${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(20000),
      headers: { Authorization: 'Bearer ' + token, Accept: [...indexes, ...images].join(', '), 'Cache-Control': 'no-cache' }
    });
    check(res.ok, `GHCR ${path}: HTTP ${res.status}`);
    return res;
  };
  const listing = await get('tags/list?n=1000');
  check(!listing.headers.has('link'), 'Incomplete GHCR tag inventory');
  const { tags } = await listing.json();
  const tagMap = new Map();
  for (const v of versions) {
    for (const tag of v.metadata.container.tags) {
      check(/^[\w][\w.-]{0,127}$/.test(tag) && !tagMap.has(tag), 'Invalid or duplicated tag');
      tagMap.set(tag, v.name);
    }
  }
  check(Array.isArray(tags) && new Set(tags).size === tagMap.size && tags.every(t => tagMap.has(t)),
    'Registry and package tag lists differ');

  const manifests = new Map();
  const jobs = [
    ...[...tagMap].map(([tag, name]) => async () => {
      const res = await get('manifests/' + tag, 'HEAD');
      check(res.headers.get('docker-content-digest') === name, 'Tag changed: ' + tag);
    }),
    ...versions.map(({ name }) => async () => {
      check(digest.test(name), 'Invalid registry digest');
      const bytes = new Uint8Array(await (await get('manifests/' + name)).arrayBuffer());
      check('sha256:' + createHash('sha256').update(bytes).digest('hex') === name,
        'Unexpected manifest content: ' + name);
      manifests.set(name, JSON.parse(new TextDecoder().decode(bytes)));
    })
  ];
  // Bound concurrent registry requests even during a large initial sweep.
  const pending = jobs.values();
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (const job of pending) await job();
  }));
  return manifests;
}

// A tag points to a version, often an index. Its platform images and build
// attestations are separate package versions that can have no tags of their own.
export function cleanupPlan(versions, expiredReleases, manifests, now = Date.now()) {
  const byName = new Map(versions.map(v => [v.name, v]));
  check(byName.size === versions.length && Number.isFinite(now), 'Invalid inventory or clock');
  const expired = new Set(expiredReleases.map(v => v.name));
  const roots = new Set();
  const dependencies = new Map(versions.map(v => [v.name, new Set()]));
  const referrers = new Map();
  const layers = new Map();
  function link(from, to, related = false) {
    check(byName.has(from) && byName.has(to), 'Unresolved manifest reference: ' + to);
    dependencies.get(from).add(to);
    if (related) {
      if (!referrers.has(to)) referrers.set(to, new Set());
      referrers.get(to).add(from);
    }
  }
  function reference(name, descriptor) {
    const ref = descriptor.annotations?.['vnd.docker.reference.digest'];
    if (ref !== undefined) link(name, ref, true);
  }
  for (const v of versions) {
    const { name } = v;
    const tags = v.metadata?.container?.tags;
    const changed = Math.max(Date.parse(v.created_at), Date.parse(v.updated_at ?? v.created_at));
    check(Number.isSafeInteger(v.id) && v.id > 0 && digest.test(name) && Array.isArray(tags)
      && Number.isFinite(changed), 'Invalid version metadata');
    if (tags.length ? !expired.has(name) : now - changed < grace) roots.add(name);

    const m = manifests.get(name);
    check(m?.schemaVersion === 2, 'Missing or invalid manifest: ' + name);
    if (m.subject !== undefined) link(name, m.subject?.digest, true);
    reference(name, m);
    if (m.artifactType && m.artifactType !== attestation) roots.add(name);
    if (indexes.includes(m.mediaType)) {
      check(Array.isArray(m.manifests) && m.manifests.length, 'Invalid manifest index');
      for (const child of m.manifests) {
        link(name, child.digest);
        reference(child.digest, child);
      }
    } else {
      check(images.includes(m.mediaType) && digest.test(m.config?.digest) && Array.isArray(m.layers)
        && m.manifests === undefined, 'Unsupported or malformed manifest: ' + name);
      if (!['application/vnd.oci.image.config.v1+json', 'application/vnd.docker.container.image.v1+json'].includes(m.config.mediaType)
          && m.artifactType !== attestation) roots.add(name);
      for (const layer of m.layers) {
        check(digest.test(layer.digest) && Number.isSafeInteger(layer.size) && layer.size >= 0, 'Invalid layer');
        if (!layers.has(layer.digest)) layers.set(layer.digest, { size: layer.size, owners: [] });
        const entry = layers.get(layer.digest);
        check(entry.size === layer.size, 'Inconsistent layer size');
        entry.owners.push(name);
      }
    }
  }

  // Expand in both directions for signatures/attestations, and down through
  // nested indexes. A shared child does not require keeping every old parent.
  for (const name of roots) {
    for (const child of dependencies.get(name)) roots.add(child);
    for (const referrer of referrers.get(name) ?? []) roots.add(referrer);
  }

  // Delete parents before children. On interruption no surviving index can
  // point at a child we already removed.
  const order = [];
  const visiting = new Set();
  const done = new Set();
  function visit(name) {
    if (roots.has(name) || done.has(name)) return;
    check(!visiting.has(name), 'Cyclic manifest dependencies');
    visiting.add(name);
    for (const child of dependencies.get(name)) visit(child);
    visiting.delete(name);
    done.add(name);
    order.push(byName.get(name));
  }
  for (const name of byName.keys()) visit(name);

  let totalBytes = 0;
  let exclusiveBytes = 0;
  for (const { size, owners } of layers.values()) {
    totalBytes += size;
    if (owners.every(name => !roots.has(name))) exclusiveBytes += size;
  }
  check(Number.isSafeInteger(totalBytes), 'Invalid total layer size');
  return { remove: order.reverse(), totalBytes, exclusiveBytes };
}
