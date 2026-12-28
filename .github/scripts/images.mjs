import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const image = 'ghcr.io/jangmalza/hamlog';
const versionsApi = 'https://api.github.com/users/jangmalza/packages/container/hamlog/versions';
const releaseTag = /^sha-[a-f0-9]{7}$/;
const digest = /^sha256:[a-f0-9]{64}$/;
const keep = 10;

function check(ok, message) {
  if (!ok) throw new Error(message);
}

function tags(version) {
  const values = version.metadata?.container?.tags;
  check(Array.isArray(values) && values.every(tag => typeof tag === 'string'), 'Invalid package metadata');
  return values;
}

function lookup(versions, tag) {
  const matches = versions.filter(v => tags(v).includes(tag));
  check(matches.length === 1 && digest.test(matches[0].name), 'Missing or ambiguous tag: ' + tag);
  return matches[0];
}

export function plan(versions, live) {
  check(releaseTag.test(live), 'Missing production version');
  const latest = lookup(versions, 'latest');
  const current = lookup(versions, live);
  const protectedImages = new Set([current.name, latest.name]);
  const releases = versions.filter(v => tags(v).some(tag => releaseTag.test(tag)));
  for (const v of releases) {
    check(Number.isSafeInteger(v.id) && v.id > 0 && Number.isFinite(Date.parse(v.created_at))
      && digest.test(v.name), 'Invalid release metadata');
  }
  releases.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.id - a.id);
  // Never delete untagged platform manifests/attestations or custom tags.
  const remove = releases.slice(keep).filter(v => tags(v).length === 1 && !protectedImages.has(v.name));
  return { releases, remove, latest, current };
}

export function rollbackTarget(versions, input) {
  const tag = input.startsWith('sha-') ? input : 'sha-' + input;
  check(releaseTag.test(tag), 'Use a release tag such as sha-42ae452');
  return { tag, target: lookup(versions, tag) };
}

async function github(suffix, method = 'GET') {
  const response = await fetch(versionsApi + suffix, {
    method, redirect: 'error', signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: 'Bearer ' + process.env.GH_TOKEN,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'hamlog-image-maintenance'
    }
  });
  check(response.status === (method === 'DELETE' ? 204 : 200),
    `Package API ${method} ${suffix}: HTTP ${response.status}`);
  if (method === 'GET') return response.json();
}

export async function inventory(request = github) {
  const versions = [];
  for (let page = 1; ; page++) {
    const batch = await request(`?per_page=100&page=${page}`);
    check(Array.isArray(batch), 'Invalid package inventory');
    versions.push(...batch);
    if (batch.length < 100) break;
  }
  check(new Set(versions.map(v => v.id)).size === versions.length, 'Package inventory changed during pagination');
  return versions;
}

async function liveTag() {
  const site = process.env.SITE_URL || 'https://tech.hamwoo.co.kr';
  const response = await fetch(new URL('/api/health', site), {
    signal: AbortSignal.timeout(10000), redirect: 'error', headers: { 'Cache-Control': 'no-cache' }
  });
  check(response.ok, 'Production health check failed: ' + response.status);
  const { status, version } = await response.json();
  check(status === 'ok' && typeof version === 'string' && releaseTag.test('sha-' + version),
    'Cannot identify the running version');
  return 'sha-' + version;
}

function report(line) {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, line + '\n');
}

export async function removeRelease(candidate, request = github) {
  // Re-read by immutable version ID immediately before deletion. Reject any tag change.
  const resource = '/' + candidate.id;
  const fresh = await request(resource);
  check(fresh.id === candidate.id && fresh.name === candidate.name &&
    tags(fresh).length === 1 && releaseTag.test(tags(fresh)[0]) &&
    tags(fresh)[0] === tags(candidate)[0], 'Version changed, stopping cleanup');
  await request(resource, 'DELETE');
}

function docker(...args) {
  return execFileSync('docker', args, { encoding: 'utf8', timeout: 120000 }).trim();
}

export function promote(target, tag, apply, run = docker) {
  check(digest.test(target.name) && releaseTag.test(tag) && tags(target).includes(tag), 'Invalid target');
  const source = image + '@' + target.name;
  // Read the revision the server agent actually reports. Never execute the selected image.
  run('pull', '--quiet', '--platform', 'linux/amd64', source);
  const revision = run('image', 'inspect', '--format', '{{index .Config.Labels "org.opencontainers.image.revision"}}', source);
  check(/^[a-f0-9]{40}$/.test(revision) && tag === 'sha-' + revision.slice(0, 7),
    'Image revision does not match the selected tag');
  if (apply) {
    run('buildx', 'imagetools', 'create', '--prefer-index=false', '--tag', image + ':latest', source);
  }
}

async function waitForRelease(tag) {
  const deadline = Date.now() + 23 * 60_000;
  while (Date.now() < deadline) {
    try {
      if (await liveTag() === tag) return;
    } catch (error) { console.warn(error.message); }
    await sleep(20000);
  }
  throw new Error('Production did not report ' + tag + '. Check hamlog-deploy.service and latest.');
}

async function main() {
  const { OPERATION, APPLY, VERSION, GITHUB_REF, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  check(GITHUB_REF === 'refs/heads/main' && GITHUB_REPOSITORY?.toLowerCase() === 'jangmalza/hamlog'
    && GH_TOKEN, 'Only run on the Hamlog main branch with package access');
  check(['cleanup', 'rollback'].includes(OPERATION), 'Invalid operation');
  const apply = APPLY === 'true';
  const live = await liveTag();
  const versions = await inventory();
  const { releases, remove, latest } = plan(versions, live);
  const tagList = v => tags(v).filter(t => releaseTag.test(t)).join(', ');
  report(`## ${OPERATION} · ${apply ? '실행' : '미리보기'}`);
  report(`운영 ${live} · latest ${tagList(latest) || latest.name} · 배포 이미지 ${releases.length}개`);
  report('');
  report('| 태그 | 생성일 (UTC) | 정리 기준 |');
  report('| --- | --- | --- |');
  for (const v of releases) {
    report(`| ${tagList(v)} | ${new Date(v.created_at).toISOString().slice(0, 10)} | ${remove.includes(v) ? '정리 대상' : '유지'} |`);
  }
  if (OPERATION === 'cleanup') {
    check(!VERSION, 'Do not set version for cleanup');
    report(`\n정리 대상 ${remove.length}개 · 유지 ${releases.length - remove.length}개`);
    if (!apply) return;
    for (const [index, candidate] of remove.entries()) {
      if (index % 10 === 0) check(await liveTag() === live, 'Production changed during cleanup');
      await removeRelease(candidate);
      console.log('Removed', tagList(candidate));
      await sleep(1200);
    }
    return;
  }
  if (!VERSION && !apply) return;
  const { tag, target } = rollbackTarget(versions, VERSION);
  report(`\n롤백 대상 ${tag} · ${target.name}`);
  if (target.name === latest.name && tag === live) return;
  check(await liveTag() === live, 'Production changed before rollback');
  promote(target, tag, apply);
  if (!apply) return;
  await waitForRelease(tag);
  report('운영 반영 확인 · ' + tag);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
