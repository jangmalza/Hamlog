import { cleanupPlan, inspectRegistry } from './manifests.mjs';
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
  // Candidates only. The manifest graph can still protect a tagged release.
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
      'Cache-Control': 'no-cache',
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

function formatBytes(bytes) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(3) + ' GB';
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(2) + ' MB';
  if (bytes >= 1e3) return (bytes / 1e3).toFixed(2) + ' KB';
  return bytes + ' B';
}

export function storageSummary(before, after, preview = false) {
  const saved = before - after;
  const percent = before ? (saved / before * 100).toFixed(2) : '0.00';
  const label = preview ? '예상 ' : '';
  return [
    '',
    '### GHCR 참조 용량 · ' + (preview ? '미리보기' : '정리 후 재조회'),
    '',
    `| 정리 전 용량 | 정리 후 ${label}용량 | ${label}확보 용량 | ${label}감소율 |`,
    '| ---: | ---: | ---: | ---: |',
    `| ${formatBytes(before)} | ${formatBytes(after)} | **${formatBytes(saved)}** | ${percent}% |`,
    '',
    '같은 다이제스트의 레이어는 한 번만 합산합니다. 확보 용량은 이미지가 참조하는 용량의 감소분이며, GHCR의 실제 디스크 회수량과 다를 수 있습니다.'
  ].join('\n');
}

function unchanged(a, b) {
  return a && b && a.id === b.id && a.name === b.name &&
    a.created_at === b.created_at && a.updated_at === b.updated_at &&
    JSON.stringify([...tags(a)].sort()) === JSON.stringify([...tags(b)].sort());
}

async function verifyInventory(remaining, request) {
  const current = await inventory(request);
  check(current.length === remaining.size && current.every(v => unchanged(v, remaining.get(v.id))),
    'Package inventory changed, stopping cleanup');
  return current;
}

// A new index can adopt an untagged image without changing that image's tags.
// Recheck the entire inventory before each DELETE, then the candidate itself.
// Digests are immutable, so an identical inventory preserves the verified graph.
export async function applyCleanup(versions, live, manifests, now, {
  request = github, health = liveTag, pause = sleep, inspect = inspectRegistry
} = {}) {
  const { remove } = cleanupPlan(versions, plan(versions, live).remove, manifests, now);
  const remaining = new Map(versions.map(v => [v.id, v]));
  for (const candidate of remove) {
    await verifyInventory(remaining, request);
    check(await health() === live, 'Production changed during cleanup');
    const resource = '/' + candidate.id;
    const fresh = await request(resource);
    check(unchanged(fresh, candidate), 'Version changed, stopping cleanup');
    await request(resource, 'DELETE');
    remaining.delete(candidate.id);
    console.log('Removed', tags(candidate)[0] ?? candidate.name);
    await pause(1200);
  }

  // GHCR may take a moment to reflect the last DELETE. Retry only reads.
  for (let attempt = 0; ; attempt++) {
    try {
      const current = await verifyInventory(remaining, request);
      const refreshed = await inspect(current);
      return cleanupPlan(current, [], refreshed, now).totalBytes;
    } catch (error) {
      if (attempt === 2) throw error;
      await pause(3000);
    }
  }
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
  const { releases, remove: expired, latest } = plan(versions, live);
  const now = Date.now();
  const manifests = OPERATION === 'cleanup' ? await inspectRegistry(versions) : null;
  const { remove, totalBytes, exclusiveBytes } = manifests
    ? cleanupPlan(versions, expired, manifests, now)
    : { remove: [], totalBytes: 0, exclusiveBytes: 0 };
  const tagList = v => tags(v).filter(t => releaseTag.test(t)).join(', ');
  report(`## ${OPERATION} · ${apply ? '실행' : '미리보기'}`);
  report(`운영 ${live} · latest ${tagList(latest) || latest.name} · 배포 이미지 ${releases.length}개`);
  report('');
  report('| 태그 | 생성일 (UTC) | 상태 |');
  report('| --- | --- | --- |');
  for (const v of releases) {
    report(`| ${tagList(v)} | ${new Date(v.created_at).toISOString().slice(0, 10)} | ${manifests ? (remove.includes(v) ? '정리 대상' : '유지') : '롤백 가능'} |`);
  }
  if (OPERATION === 'cleanup') {
    check(!VERSION, 'Do not set version for cleanup');
    const untagged = versions.filter(v => !tags(v).length);
    const orphaned = remove.filter(v => !tags(v).length);
    report(`\n배포 버전 정리 대상 ${remove.length - orphaned.length}개 · 무태그 정리 대상 ${orphaned.length}/${untagged.length}개`);
    if (!apply) report(storageSummary(totalBytes, totalBytes - exclusiveBytes, true));
    if (orphaned.length) {
      report('\n<details><summary>무태그 정리 대상</summary>\n');
      for (const v of orphaned) report(`- ${v.name} · ${new Date(v.created_at).toISOString().slice(0, 10)}`);
      report('\n</details>');
    }
    if (apply) {
      let afterBytes;
      try {
        afterBytes = await applyCleanup(versions, live, manifests, now);
      } catch (error) {
        report(`\n정리 전 용량 **${formatBytes(totalBytes)}** · 정리 또는 재조회 실패로 정리 후 용량과 확보 용량을 확인할 수 없습니다.`);
        throw error;
      }
      report(`삭제 완료 · ${remove.length}개`);
      report(storageSummary(totalBytes, afterBytes));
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
