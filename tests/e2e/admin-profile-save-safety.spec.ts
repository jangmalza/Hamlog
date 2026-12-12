import { expect, test, type Page, type Route } from '@playwright/test';
import type { SiteMeta } from '../../src/types/blog';

const cacheKey = 'hamlog-admin-profile-draft';
const savedNotice = '자기소개 정보가 저장되었습니다.';
const unsavedNotice = `${savedNotice} 저장되지 않은 변경이 남아 있습니다.`;

const fixtureProfile = (): SiteMeta => ({
  title: '프로필 저장 검증', name: '작성자', role: '개발자', tagline: '기본 태그라인',
  description: '소개 문장', location: '서울', profileImage: '/avatar.jpg',
  favicon: '/avatar.jpg', email: 'author@example.test', siteUrl: 'https://example.test',
  now: '프로필 편집', stack: ['TypeScript'],
  social: { github: '', linkedin: '', twitter: '', instagram: '', threads: '', telegram: '' },
  display: {
    showProfileImage: true, showLocation: true, showEmail: true,
    showSocialLinks: true, showNow: true, showStack: true
  }
});

const deferred = () => {
  let resolve = () => {};
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
};

interface MockOptions {
  // What GET /api/profile answers; by default the full fixture profile.
  reply?: () => { profile: SiteMeta; scope?: 'admin' | 'public' };
  // Wait until the editor shows the profile (off when the load should fail).
  waitForEditor?: boolean;
  // Awaited before each GET /api/profile is answered.
  beforeLoad?: () => Promise<void> | undefined;
  // Whether GET /api/profile fails (502) this time.
  loadFails?: () => boolean;
}

async function mockAdmin(
  page: Page,
  onSave: (route: Route, profile: SiteMeta) => Promise<void>,
  { reply, waitForEditor = true, beforeLoad, loadFails }: MockOptions = {}
) {
  const profile = fixtureProfile();
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  // Keep all API traffic mocked, including authentication and unrelated bootstrap reads.
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/profile') {
      if (request.method() === 'PUT') return onSave(route, request.postDataJSON() as SiteMeta);
      await beforeLoad?.();
      if (loadFails?.()) return route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' });
      return route.fulfill({ json: reply ? reply() : { profile } });
    }
    if (path === '/api/auth/config') return route.fulfill({ json: { mode: 'password' } });
    if (path === '/api/auth/me') return route.fulfill({ json: { user: { role: 'admin' } } });
    if (path === '/api/posts') return route.fulfill({ json: { posts: [], total: 0 } });
    if (path === '/api/categories') return route.fulfill({ json: { categories: [], total: 0 } });
    return route.fulfill({ status: 404, json: { message: `Unmocked API: ${path}` } });
  });
  await page.goto('/admin?section=profile', { waitUntil: 'domcontentloaded' });
  if (waitForEditor) {
    await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveValue(reply ? reply().profile.title : profile.title);
  }
}

// The browser copy keeps the input together with the server copy it was built on.
const cachedProfile = (page: Page) => page.evaluate(key => {
  const raw = localStorage.getItem(key);
  return raw ? (JSON.parse(raw) as { draft: SiteMeta }).draft : null;
}, cacheKey);

const displayToggle = (page: Page, label: string) => page.locator('section')
  .filter({ has: page.getByRole('heading', { name: '자기소개 요소 표시 설정', exact: true }) })
  .locator('div.flex.items-center')
  .filter({ has: page.getByText(label, { exact: true }) })
  .getByRole('button');

test('delayed profile success preserves newer fields, nested settings and the cached draft', async ({ page }) => {
  const pending = deferred();
  const requests: SiteMeta[] = [];
  await mockAdmin(page, async (route, submitted) => {
    requests.push(submitted);
    if (requests.length === 1) await pending.promise;
    await route.fulfill({ json: { profile: {
      ...submitted,
      display: { ...submitted.display, showLocation: false }
    } } });
  });
  const title = page.getByLabel('블로그 이름', { exact: true });
  await title.fill('  제출한 제목  ');
  await page.getByLabel('이름', { exact: true }).fill('  정리할 작성자  ');
  await page.getByLabel('GitHub', { exact: true }).fill('  https://github.com/submitted  ');
  await page.getByLabel('LinkedIn', { exact: true }).fill('  https://linkedin.com/in/submitted  ');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(title).toBeEditable();
  await title.fill('저장 중 작성한 최신 제목');
  await page.getByLabel('GitHub', { exact: true }).fill('https://github.com/newer');
  await displayToggle(page, '이메일').click();
  await page.getByPlaceholder('스택 추가', { exact: true }).fill('React');
  await page.getByPlaceholder('스택 추가', { exact: true }).press('Enter');
  pending.resolve();
  await expect(page.getByText(unsavedNotice, { exact: true })).toBeVisible();
  await expect(title).toHaveValue('저장 중 작성한 최신 제목');
  await expect(page.getByLabel('이름', { exact: true })).toHaveValue('정리할 작성자');
  await expect(page.getByLabel('GitHub', { exact: true })).toHaveValue('https://github.com/newer');
  await expect(page.getByLabel('LinkedIn', { exact: true })).toHaveValue('https://linkedin.com/in/submitted');
  await expect(displayToggle(page, '이메일')).toHaveText('숨김');
  await expect(displayToggle(page, '로케이션')).toHaveText('숨김');
  await expect.poll(() => cachedProfile(page)).toEqual({
    ...requests[0], title: '저장 중 작성한 최신 제목',
    social: { ...requests[0].social, github: 'https://github.com/newer' },
    display: { ...requests[0].display, showEmail: false, showLocation: false },
    stack: ['TypeScript', 'React']
  });
  expect(requests[0].title).toBe('제출한 제목');
  expect(requests[0].social.github).toBe('https://github.com/submitted');
  expect(requests[0].display.showEmail).toBe(true);
  expect(requests[0].stack).toEqual(['TypeScript']);

  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
  await expect(page.getByText(unsavedNotice, { exact: true })).toBeHidden();
  expect(requests[1].title).toBe('저장 중 작성한 최신 제목');
  expect(requests[1].social.github).toBe('https://github.com/newer');
  expect(requests[1].display.showEmail).toBe(false);
  expect(requests[1].stack).toEqual(['TypeScript', 'React']);
  await expect.poll(() => cachedProfile(page)).toEqual(requests[1]);

  // The last successful response remains the baseline for subsequent typing.
  await title.fill('저장 후 추가 입력');
  await expect(page.getByText(unsavedNotice, { exact: true })).toBeVisible();
  await title.fill(requests[1].title);
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
});

test('unchanged profile success applies server normalization and reports a saved draft', async ({ page }) => {
  const pending = deferred();
  let submitted: SiteMeta | undefined;
  let saved: SiteMeta | undefined;
  await mockAdmin(page, async (route, profile) => {
    submitted = profile;
    await pending.promise;
    saved = { ...profile, tagline: '서버에서 정리한 태그라인' };
    await route.fulfill({ json: { profile: saved } });
  });
  await page.getByLabel('블로그 이름', { exact: true }).fill('  정리할 제목  ');
  await page.getByLabel('GitHub', { exact: true }).fill('  https://github.com/normalized  ');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => submitted?.title).toBe('정리할 제목');
  pending.resolve();
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
  await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveValue('정리할 제목');
  await expect(page.getByLabel('GitHub', { exact: true })).toHaveValue('https://github.com/normalized');
  await expect(page.getByLabel('태그라인', { exact: false })).toHaveValue('서버에서 정리한 태그라인');
  await expect.poll(() => cachedProfile(page)).toEqual(saved);
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toBeEnabled();
});

test('failed profile saves keep newer input and cached recovery, and allow a retry', async ({ page }) => {
  const pending = deferred();
  const requests: SiteMeta[] = [];
  await mockAdmin(page, async (route, profile) => {
    requests.push(profile);
    if (requests.length === 1) {
      await pending.promise;
      return route.fulfill({ status: 500, json: { message: '프로필 저장 실패 테스트' } });
    }
    return route.fulfill({ json: { profile } });
  });
  const title = page.getByLabel('블로그 이름', { exact: true });
  await title.fill('실패할 제출 제목');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => requests.length).toBe(1);
  await title.fill('실패해도 남길 최신 제목');
  await page.getByLabel('GitHub', { exact: true }).fill('https://github.com/recovery');
  await displayToggle(page, '이메일').click();
  const beforeFailure = await cachedProfile(page);
  pending.resolve();
  await expect(page.getByText('프로필 저장 실패 테스트', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toBeEnabled();
  await expect(title).toHaveValue('실패해도 남길 최신 제목');
  await expect(page.getByLabel('GitHub', { exact: true })).toHaveValue('https://github.com/recovery');
  await expect(displayToggle(page, '이메일')).toHaveText('숨김');
  expect(await cachedProfile(page)).toEqual(beforeFailure);
  await expect(page.getByText(savedNotice, { exact: true })).toBeHidden();
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
  await expect(page.getByText('프로필 저장 실패 테스트', { exact: true })).toBeHidden();
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(beforeFailure);
  expect(await cachedProfile(page)).toEqual(beforeFailure);
});

test('same-turn repeated profile save callbacks issue only one request', async ({ page }) => {
  const pending = deferred();
  const requests: SiteMeta[] = [];
  await mockAdmin(page, async (route, profile) => {
    requests.push(profile);
    await pending.promise;
    return route.fulfill({ json: { profile } });
  });
  await page.getByLabel('블로그 이름', { exact: true }).fill('중복 저장 방지');
  await page.getByRole('button', { name: '소개 저장', exact: true }).evaluate(button => {
    // Invoke the same render's callback directly to test the hook guard itself,
    // independently of the button's disabled state after React rerenders.
    const propsKey = Object.keys(button).find(key => key.startsWith('__reactProps$'));
    if (!propsKey) throw new Error('React save-button props not found');
    const props = (button as unknown as Record<string, { onClick: () => void }>)[propsKey];
    const save = props.onClick;
    save();
    save();
    save();
  });
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.getByRole('button', { name: '저장 중...', exact: true })).toBeDisabled();
  pending.resolve();
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
  await page.getByLabel('블로그 이름', { exact: true }).fill('다음 저장 가능');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
  expect(requests[1].title).toBe('다음 저장 가능');
});

const recoveredNotice = '저장하지 않은 입력을 이 브라우저에서 다시 열었습니다. 저장하면 반영되고, 되돌리기를 누르면 저장된 내용으로 돌아갑니다.';

test('input kept after a failed save reopens after a reload, and revert discards it', async ({ page }) => {
  await mockAdmin(page, route => route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }));
  const title = page.getByLabel('블로그 이름', { exact: true });
  await title.fill('저장하지 못한 제목');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toBeEnabled();
  await expect(page.getByText(savedNotice, { exact: true })).toBeHidden();

  // The server copy has not changed, so the input comes back on top of it.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(title).toHaveValue('저장하지 못한 제목');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();

  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect(title).toHaveValue(fixtureProfile().title);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(title).toHaveValue(fixtureProfile().title);
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeHidden();
});

test('input kept on an older server copy is not reopened over a newer one', async ({ page }) => {
  const older = { ...fixtureProfile(), title: '예전 서버 제목' };
  await page.addInitScript(({ key, cached }) => {
    localStorage.setItem(key, JSON.stringify(cached));
  }, { key: cacheKey, cached: { base: older, draft: { ...older, title: '예전에 고치던 제목' } } });
  // mockAdmin waits until the field shows the current server title.
  await mockAdmin(page, route => route.fulfill({ status: 500, json: { message: 'unused' } }));
  await expect(page.getByText('이 브라우저에 저장하지 않은 입력이 있었지만, 그사이 소개 정보가 바뀌어 열지 않았습니다.', { exact: true })).toBeVisible();
});

const outdatedNotice = '이 브라우저에 저장하지 않은 입력이 있었지만, 그사이 소개 정보가 바뀌어 열지 않았습니다.';
const seedCache = (page: Page, value: unknown) => page.addInitScript(({ key, cached }) => {
  // Seed once: later loads must see what the page itself wrote.
  if (sessionStorage.getItem('seeded-profile-cache')) return;
  sessionStorage.setItem('seeded-profile-cache', '1');
  localStorage.setItem(key, JSON.stringify(cached));
}, { key: cacheKey, cached: value });

test('a reader copy of the profile is not opened for editing, and the input kept here waits for a sign-in', async ({ page }) => {
  const full = fixtureProfile();
  const cached = { base: full, draft: { ...full, title: '보존할 입력' } };
  await seedCache(page, cached);
  // An expired session: the server answers with the reader's copy, without the hidden email.
  let signedIn = false;
  await mockAdmin(page, route => route.fulfill({ status: 500, json: { message: 'unused' } }), {
    reply: () => (signedIn ? { profile: full, scope: 'admin' } : { profile: { ...full, email: '' }, scope: 'public' }),
    waitForEditor: false
  });
  await expect(page.getByText('로그인이 만료되어 소개 정보를 불러오지 못했습니다. 새로고침한 뒤 다시 로그인해 주세요.', { exact: true })).toBeVisible();
  await expect(page.getByText('소개 정보를 불러오지 못했습니다. 새로고침 후 다시 시도해 주세요.', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveCount(0);
  await expect(page.getByText(outdatedNotice, { exact: true })).toHaveCount(0);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), cacheKey)).toEqual(cached);

  signedIn = true;
  await page.getByRole('button', { name: '다시 불러오기', exact: true }).click();
  await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveValue('보존할 입력');
  await expect(page.getByLabel('이메일', { exact: true })).toHaveValue(full.email);
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
});

test('input that was saved but lost its reply opens without saying it was left out', async ({ page }) => {
  const before = fixtureProfile();
  // Typed as the user left it; the server trimmed it and dropped the trailing slash.
  await seedCache(page, {
    base: before,
    draft: { ...before, siteUrl: 'https://new.example/', tagline: '  새 태그  ', titleSuffix: ' 새 문구 ' }
  });
  const saved = { ...before, siteUrl: 'https://new.example', tagline: '새 태그', titleSuffix: '새 문구' };
  await mockAdmin(page, route => route.fulfill({ status: 500, json: { message: 'unused' } }), {
    reply: () => ({ profile: saved, scope: 'admin' })
  });
  await expect(page.getByLabel(/^사이트 주소/)).toHaveValue('https://new.example');
  await expect(page.getByLabel(/^태그라인/)).toHaveValue('새 태그');
  await expect(page.getByLabel(/^제목 뒤 문구/)).toHaveValue('새 문구');
  await expect(page.getByText(outdatedNotice, { exact: true })).toHaveCount(0);
  await expect(page.getByText(recoveredNotice, { exact: true })).toHaveCount(0);
});

test('input typed after a save whose reply was lost reopens on top of what that save stored', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  await mockAdmin(page, async (route, profile) => {
    // The save reaches the server, but its reply is lost on the way back.
    server = { ...server, ...profile };
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const role = page.getByLabel('역할', { exact: true });
  await name.fill('저장된 새 이름');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => server.name).toBe('저장된 새 이름');
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toBeEnabled();
  await expect(page.getByText(savedNotice, { exact: true })).toBeHidden();
  await role.fill('저장 실패 뒤 입력한 역할');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('저장된 새 이름');
  await expect(role).toHaveValue('저장 실패 뒤 입력한 역할');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  await expect(page.getByText(outdatedNotice, { exact: true })).toHaveCount(0);
  // The browser copy now builds on the stored profile, with no save left unconfirmed.
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), cacheKey);
  expect(stored.base.name).toBe('저장된 새 이름');
  expect(stored.draft.role).toBe('저장 실패 뒤 입력한 역할');
  expect(stored.pending).toBeUndefined();
});

// What this browser keeps of the saves that may have reached the server: a
// fingerprint of each, the one sent first first (none: an empty list).
const pendingSaves = (page: Page) => page.evaluate(key => (
  (JSON.parse(localStorage.getItem(key) ?? 'null')?.pending ?? []) as string[]
), cacheKey);

const storedCopy = (page: Page) => page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), cacheKey);

test('a save that never reached the server leaves the input to reopen on the copy it was built on', async ({ page }) => {
  const server = fixtureProfile();
  await mockAdmin(page, route => route.abort('failed'), { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  await name.fill('보내지 못한 이름');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toBeEnabled();
  expect(await pendingSaves(page)).toHaveLength(1);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('보내지 못한 이름');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
});

test('images sent by saves whose reply never came stay out of image cleanup while those saves may land', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  let mode: 'offline' | 'lands' | 'online' = 'offline';
  let loadFails = false;
  await mockAdmin(page, async (route, profile) => {
    if (mode === 'online') {
      server = { ...server, ...profile };
      return route.fulfill({ json: { profile: server } });
    }
    // 'lands': the save reaches the server, but its reply is lost.
    if (mode === 'lands') server = { ...server, ...profile };
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }), loadFails: () => loadFails });
  const image = page.getByLabel(/^프로필 이미지 URL/);
  const role = page.getByLabel('역할', { exact: true });
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  const sendAs = async (next: typeof mode) => {
    mode = next;
    await save.click();
    await expect(save).toBeEnabled();
  };
  const keptImages = async () => (await storedCopy(page)).pendingUploads;
  await image.fill('/uploads/sent-avatar.webp');
  await sendAs('offline');
  await image.fill('/api/images/later-avatar.webp?width=320');
  await sendAs('offline');
  // The input has moved on, but either save may still store its image.
  await image.fill('/uploads/typed-avatar.webp');
  const sentImages = ['/uploads/sent-avatar.webp', '/api/images/later-avatar.webp'];
  expect(await keptImages()).toEqual(sentImages);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(image).toHaveValue('/uploads/typed-avatar.webp');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  expect(await keptImages()).toEqual(sentImages);

  // The last save sent lands: none is left that may still land, nor their images.
  await role.fill('저장된 역할');
  await sendAs('lands');
  await image.fill('/uploads/after-avatar.webp');
  // Loaded once, by the retry after a failed load, as a production build does
  // (a development build loads twice on opening, and the second load reads
  // the copy the first one wrote).
  loadFails = true;
  await page.reload({ waitUntil: 'domcontentloaded' });
  const retryLoad = page.getByRole('button', { name: '다시 불러오기', exact: true });
  await expect(retryLoad).toBeVisible();
  loadFails = false;
  await retryLoad.click();
  await expect(image).toHaveValue('/uploads/after-avatar.webp');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  expect(await pendingSaves(page)).toEqual([]);
  await sendAs('offline');
  expect(await keptImages()).toEqual(['/uploads/after-avatar.webp']);

  // A save that goes through settles them all.
  await sendAs('online');
  await expect(page.getByText(savedNotice, { exact: true })).toBeVisible();
  const settled = await storedCopy(page);
  expect(settled.pending).toBeUndefined();
  expect(settled.pendingUploads).toBeUndefined();
  await image.fill('/uploads/final-avatar.webp');
  await sendAs('offline');
  expect(await keptImages()).toEqual(['/uploads/final-avatar.webp']);
});

test('a save that reached the server is still recognised after many retries that did not', async ({ page }) => {
  test.slow();
  let server: SiteMeta = fixtureProfile();
  let saves = 0;
  let refuse = false;
  let held: ReturnType<typeof deferred> | null = null;
  await mockAdmin(page, async (route, profile) => {
    saves += 1;
    if (refuse) return route.fulfill({ status: 401, json: { message: '로그인이 만료되었습니다.' } });
    // The first save reaches the server and loses its reply; the retries after it fail offline.
    if (saves === 1) server = { ...server, ...profile };
    await held?.promise;
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const role = page.getByLabel('역할', { exact: true });
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  const retry = async (value: string) => {
    await role.fill(value);
    await save.click();
    await expect(save).toBeEnabled();
  };
  await name.fill('저장된 새 이름');
  await save.click();
  await expect.poll(() => server.name).toBe('저장된 새 이름');
  await expect(save).toBeEnabled();
  const [landed] = await pendingSaves(page);
  // The same input sent again and again is kept once.
  for (let attempt = 0; attempt < 3; attempt += 1) await retry('재시도한 역할');
  expect(await pendingSaves(page)).toHaveLength(2);
  // Fifty at most, and up to there the first one is still known.
  for (let attempt = 1; attempt <= 48; attempt += 1) await retry(`재시도한 역할 ${attempt}`);
  expect(saves).toBe(52);
  const kept = await pendingSaves(page);
  expect(kept).toHaveLength(50);
  expect(new Set(kept).size).toBe(50);
  expect(kept[0]).toBe(landed);

  // Refused with fifty kept: nothing kept goes to make room.
  refuse = true;
  await role.fill('거절될 역할');
  await save.click();
  await expect(page.getByText('로그인이 만료되었습니다.')).toBeVisible();
  expect(await pendingSaves(page)).toEqual(kept);

  await role.fill('저장하지 않은 역할');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('저장된 새 이름');
  await expect(role).toHaveValue('저장하지 않은 역할');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  await expect(page.getByText(outdatedNotice, { exact: true })).toHaveCount(0);
  // The save that landed is done; those sent after it may still be waiting.
  expect(await pendingSaves(page)).toEqual(kept.slice(1));

  // Past fifty the oldest go first, and a save on its way comes on top until it fails.
  refuse = false;
  await retry('하나 더 보낸 역할');
  const full = await pendingSaves(page);
  expect(full).toHaveLength(50);
  expect(full.slice(0, -1)).toEqual(kept.slice(1));
  held = deferred();
  await role.fill('보내는 중인 역할');
  await save.click();
  await expect.poll(async () => (await pendingSaves(page)).length).toBe(51);
  held.resolve();
  await expect(save).toBeEnabled();
  const trimmed = await pendingSaves(page);
  expect(trimmed).toHaveLength(50);
  expect(trimmed.slice(0, -1)).toEqual(full.slice(1));
});

test('a record left at fifty and one by a page closed mid-save makes room as the next save goes', async ({ page }) => {
  const server = fixtureProfile();
  const carried = Array.from({ length: 51 }, (_, index) => `carried${index}`);
  await seedCache(page, { base: server, draft: { ...server, role: '이어서 고치던 역할' }, pending: carried });
  const held = deferred();
  await mockAdmin(page, async route => {
    await held.promise;
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  await expect(page.getByLabel('역할', { exact: true })).toHaveValue('이어서 고치던 역할');
  expect(await pendingSaves(page)).toEqual(carried);
  await save.click();
  await expect.poll(async () => (await pendingSaves(page)).slice(0, -1)).toEqual(carried.slice(1));
  expect(await pendingSaves(page)).toHaveLength(51);
  held.resolve();
  await expect(save).toBeEnabled();
  const trimmed = await pendingSaves(page);
  expect(trimmed).toHaveLength(50);
  expect(trimmed.slice(0, -1)).toEqual(carried.slice(2));
});

test('a save the server refused is not kept as one that may have reached it', async ({ page }) => {
  await mockAdmin(page, route => route.fulfill({ status: 400, json: { message: '입력값을 확인해 주세요.' } }));
  await page.getByLabel('이름', { exact: true }).fill('거절된 이름');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect(page.getByText('입력값을 확인해 주세요.')).toBeVisible();
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), cacheKey);
  expect(stored.draft.name).toBe('거절된 이름');
  expect(stored.pending).toBeUndefined();
});

test('a save the server refuses leaves the saves kept before it as they were', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  let saves = 0;
  let refuse = false;
  await mockAdmin(page, async (route, profile) => {
    saves += 1;
    if (refuse) return route.fulfill({ status: 401, json: { message: '로그인이 만료되었습니다.' } });
    // The second save reaches the server and loses its reply; the others fail offline.
    if (saves === 2) server = { ...server, ...profile };
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const role = page.getByLabel('역할', { exact: true });
  const image = page.getByLabel(/^프로필 이미지 URL/);
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  await name.fill('보내지 못한 이름');
  await save.click();
  await expect(save).toBeEnabled();
  await name.fill('저장된 새 이름');
  await save.click();
  await expect.poll(() => server.name).toBe('저장된 새 이름');
  await expect(save).toBeEnabled();
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    await role.fill(`재시도한 역할 ${attempt}`);
    await save.click();
    await expect(save).toBeEnabled();
  }
  const kept = await pendingSaves(page);
  expect(kept).toHaveLength(5);

  // Refused: neither that save nor the image it sent is kept.
  refuse = true;
  await role.fill('거절될 역할');
  await image.fill('/uploads/refused-avatar.webp');
  await save.click();
  await expect(page.getByText('로그인이 만료되었습니다.')).toBeVisible();
  expect(await pendingSaves(page)).toEqual(kept);
  expect((await storedCopy(page)).pendingUploads).toBeUndefined();
  // The input of a kept save, sent again and refused: the save sent first may
  // still have reached the server, so it stays where it was.
  await image.fill(fixtureProfile().profileImage);
  await role.fill('개발자');
  await save.click();
  await expect(save).toBeEnabled();
  expect(await pendingSaves(page)).toEqual(kept);

  await role.fill('저장하지 않은 역할');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('저장된 새 이름');
  await expect(role).toHaveValue('저장하지 않은 역할');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  await expect(page.getByText(outdatedNotice, { exact: true })).toHaveCount(0);
  expect(await pendingSaves(page)).toEqual(kept.slice(2));
});

test('saves sent before one that landed are not kept: a server copy going back to one of them is a change made elsewhere', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  await mockAdmin(page, async (route, profile) => {
    // Every save reaches the server and loses its reply.
    server = { ...server, ...profile };
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const role = page.getByLabel('역할', { exact: true });
  const tagline = page.getByLabel(/^태그라인/);
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  await name.fill('첫 저장 이름');
  await save.click();
  await expect.poll(() => server.name).toBe('첫 저장 이름');
  await expect(save).toBeEnabled();
  await role.fill('두 번째 저장 역할');
  await save.click();
  await expect.poll(() => server.role).toBe('두 번째 저장 역할');
  await expect(save).toBeEnabled();
  await tagline.fill('저장하지 않은 태그라인');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(role).toHaveValue('두 번째 저장 역할');
  await expect(tagline).toHaveValue('저장하지 않은 태그라인');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  expect(await pendingSaves(page)).toEqual([]);

  // Another device puts the role back: the server copy is again what the first save stored.
  server = { ...server, role: fixtureProfile().role };
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText(outdatedNotice, { exact: true })).toBeVisible();
  await expect(role).toHaveValue(fixtureProfile().role);
  await expect(tagline).toHaveValue(fixtureProfile().tagline);
});

test('input sent again counts as sent last', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  let landing = false;
  await mockAdmin(page, async (route, profile) => {
    // Offline but for one save, which reaches the server and loses its reply.
    if (landing) server = { ...server, ...profile };
    landing = false;
    await route.abort('failed');
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const tagline = page.getByLabel(/^태그라인/);
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  await name.fill('처음 이름');
  await save.click();
  await expect(save).toBeEnabled();
  await name.fill('바꿨다 되돌린 이름');
  await save.click();
  await expect(save).toBeEnabled();
  // The first input again: this time it reaches the server.
  landing = true;
  await name.fill('처음 이름');
  await save.click();
  await expect.poll(() => server.name).toBe('처음 이름');
  await expect(save).toBeEnabled();
  await tagline.fill('저장하지 않은 태그라인');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(tagline).toHaveValue('저장하지 않은 태그라인');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  // The save in between was sent before the one that landed.
  expect(await pendingSaves(page)).toEqual([]);

  // Another device sets what that save in between sent: a change made elsewhere.
  server = { ...server, name: '바꿨다 되돌린 이름' };
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByText(outdatedNotice, { exact: true })).toBeVisible();
  await expect(tagline).toHaveValue(fixtureProfile().tagline);
});

test('saving waits while the revert loads: the input is about to be replaced by a copy read before any save', async ({ page }) => {
  let saves = 0;
  let loading: ReturnType<typeof deferred> | null = null;
  await mockAdmin(page, async route => {
    saves += 1;
    return route.abort('failed');
  }, { beforeLoad: () => loading?.promise });
  const name = page.getByLabel('이름', { exact: true });
  const save = page.getByRole('button', { name: '소개 저장', exact: true });
  await name.fill('보내지 못한 이름');
  await save.click();
  await expect(save).toBeEnabled();
  expect(await pendingSaves(page)).toHaveLength(1);

  loading = deferred();
  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect(save).toBeDisabled();
  loading.resolve();
  await expect(name).toHaveValue(fixtureProfile().name);
  await expect(save).toBeEnabled();
  expect(saves).toBe(1);
  expect(await pendingSaves(page)).toEqual([]);
});

// Leaves the admin page for the site and comes back, once the admin page is
// really gone: the profile section then opens anew and loads again.
async function leaveAndReturn(page: Page) {
  await page.getByRole('link', { name: '사이트로 돌아가기' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('link', { name: '사이트로 돌아가기' })).toHaveCount(0);
  await page.goBack();
}

test('a revert that ends after the admin page was left leaves the input the profile reopened since', async ({ page }) => {
  let hold: Promise<void> | null = null;
  let released = false;
  await mockAdmin(page, async route => route.abort('failed'), {
    beforeLoad: () => {
      const wait = hold;
      hold = null;
      return wait ?? undefined;
    }
  });
  const name = page.getByLabel('이름', { exact: true });
  await name.fill('되돌리려던 이름');
  const held = deferred();
  hold = held.promise.then(() => { released = true; });
  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect.poll(() => hold).toBeNull();
  const before = await page.evaluate(key => localStorage.getItem(key), cacheKey);

  await leaveAndReturn(page);
  await expect(name).toHaveValue('되돌리려던 이름');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  // The section opened again wrote the very same copy: only the page being
  // gone keeps the old revert from writing over it.
  expect(await page.evaluate(key => localStorage.getItem(key), cacheKey)).toBe(before);
  held.resolve();
  await expect.poll(() => released).toBe(true);
  await page.evaluate(() => new Promise(done => setTimeout(done, 150)));
  expect((await storedCopy(page)).draft.name).toBe('되돌리려던 이름');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('되돌리려던 이름');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
});

for (const typed of ['before', 'while'] as const) {
  test(`a revert in one tab leaves the input another tab wrote in the browser copy ${typed} it loads`, async ({ page }) => {
    let hold: Promise<void> | null = null;
    let released = false;
    const beforeLoad = () => {
      const wait = hold;
      hold = null;
      return wait ?? undefined;
    };
    await mockAdmin(page, async route => route.abort('failed'), { beforeLoad });
    const name = page.getByLabel('이름', { exact: true });
    const revert = page.getByRole('button', { name: '되돌리기', exact: true });
    await name.fill('첫 탭의 이름');
    const held = deferred();
    hold = held.promise.then(() => { released = true; });
    if (typed === 'while') {
      await revert.click();
      await expect.poll(() => hold).toBeNull();
    }

    // Another tab opens the input kept here and adds to it.
    const other = await page.context().newPage();
    await mockAdmin(other, async route => route.abort('failed'), { beforeLoad: () => undefined });
    await expect(other.getByLabel('이름', { exact: true })).toHaveValue('첫 탭의 이름');
    await other.getByLabel('역할', { exact: true }).fill('다른 탭에서 입력한 역할');
    if (typed === 'before') await revert.click();
    held.resolve();
    await expect.poll(() => released).toBe(true);
    // The revert discards the input on its own screen only.
    await expect(name).toHaveValue(fixtureProfile().name);
    await page.evaluate(() => new Promise(done => setTimeout(done, 150)));
    const stored = await storedCopy(other);
    expect(stored.draft.name).toBe('첫 탭의 이름');
    expect(stored.draft.role).toBe('다른 탭에서 입력한 역할');

    await other.reload({ waitUntil: 'domcontentloaded' });
    await expect(other.getByLabel('역할', { exact: true })).toHaveValue('다른 탭에서 입력한 역할');
    await expect(other.getByText(recoveredNotice, { exact: true })).toBeVisible();
  });
}

test('a first load answered late, with a copy read before another tab saved, leaves that tab\'s input in the browser copy', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  const held = deferred();
  const stale: SiteMeta[] = [];
  let answeredLate = 0;
  const reply = () => ({ profile: stale.shift() ?? server, scope: 'admin' as const });
  const onSave = async (route: Route, profile: SiteMeta) => {
    server = { ...server, ...profile };
    await route.fulfill({ json: { profile: server } });
  };
  // This tab's loads wait, each with the server copy as it was when asked.
  await mockAdmin(page, onSave, {
    reply,
    waitForEditor: false,
    beforeLoad: () => {
      const asked = server;
      return held.promise.then(() => {
        stale.push(asked);
        answeredLate += 1;
      });
    }
  });
  await expect(page.getByText('소개 정보를 불러오는 중...')).toBeVisible();

  // Meanwhile another tab saves, then types more.
  const other = await page.context().newPage();
  await mockAdmin(other, onSave, { reply });
  await other.getByLabel('이름', { exact: true }).fill('다른 탭에서 저장한 이름');
  await other.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect(other.getByText(savedNotice, { exact: true })).toBeVisible();
  await other.getByLabel('역할', { exact: true }).fill('저장 뒤 입력한 역할');

  const loads = answeredLate;
  held.resolve();
  await expect.poll(() => answeredLate).toBeGreaterThan(loads);
  await expect(page.getByLabel('이름', { exact: true })).toHaveValue(fixtureProfile().name);
  await page.evaluate(() => new Promise(done => setTimeout(done, 150)));
  const stored = await storedCopy(other);
  expect(stored.draft.name).toBe('다른 탭에서 저장한 이름');
  expect(stored.draft.role).toBe('저장 뒤 입력한 역할');

  await other.reload({ waitUntil: 'domcontentloaded' });
  await expect(other.getByLabel('역할', { exact: true })).toHaveValue('저장 뒤 입력한 역할');
  await expect(other.getByText(recoveredNotice, { exact: true })).toBeVisible();
});

for (const outcome of ['fails', 'goes through'] as const) {
  test(`a save that ${outcome} after another tab wrote newer input leaves that input in the browser copy`, async ({ page }) => {
    let server: SiteMeta = fixtureProfile();
    const held = deferred();
    let saves = 0;
    let answered = false;
    const onSave = async (route: Route, profile: SiteMeta) => {
      saves += 1;
      await held.promise;
      if (outcome === 'fails') await route.abort('failed');
      else {
        server = { ...server, ...profile };
        await route.fulfill({ json: { profile: server } });
      }
      answered = true;
    };
    const reply = () => ({ profile: server, scope: 'admin' as const });
    await mockAdmin(page, onSave, { reply });
    const save = page.getByRole('button', { name: '소개 저장', exact: true });
    await page.getByLabel('이름', { exact: true }).fill('첫 탭의 이름');
    await save.click();
    await expect.poll(() => saves).toBe(1);

    // Another tab opens the input kept here and adds to it.
    const other = await page.context().newPage();
    await mockAdmin(other, onSave, { reply });
    await expect(other.getByLabel('이름', { exact: true })).toHaveValue('첫 탭의 이름');
    await other.getByLabel('역할', { exact: true }).fill('다른 탭에서 입력한 역할');
    held.resolve();
    await expect.poll(() => answered).toBe(true);
    await expect(save).toBeEnabled();
    const stored = await storedCopy(other);
    expect(stored.draft.name).toBe('첫 탭의 이름');
    expect(stored.draft.role).toBe('다른 탭에서 입력한 역할');

    // Whether or not that save landed, the input comes back on top of the server copy.
    await other.reload({ waitUntil: 'domcontentloaded' });
    await expect(other.getByLabel('역할', { exact: true })).toHaveValue('다른 탭에서 입력한 역할');
    await expect(other.getByLabel('이름', { exact: true })).toHaveValue('첫 탭의 이름');
    await expect(other.getByText(recoveredNotice, { exact: true })).toBeVisible();
  });
}

test('a save that ends after the profile was opened again leaves the newer input in the browser copy', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  const held = deferred();
  let saves = 0;
  let answered = false;
  await mockAdmin(page, async (route, profile) => {
    saves += 1;
    await held.promise;
    server = { ...server, ...profile };
    await route.fulfill({ json: { profile: server } });
    answered = true;
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const role = page.getByLabel('역할', { exact: true });
  await name.fill('떠나기 전 이름');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => saves).toBe(1);
  // Out to the site and back: the profile opens anew, with the input kept
  // here, while the save sent before leaving still waits.
  await leaveAndReturn(page);
  await expect(name).toHaveValue('떠나기 전 이름');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toBeEnabled();
  await role.fill('돌아와서 입력한 역할');
  held.resolve();
  await expect.poll(() => answered).toBe(true);
  await page.evaluate(() => new Promise(done => setTimeout(done, 100)));
  expect((await storedCopy(page)).draft.role).toBe('돌아와서 입력한 역할');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('떠나기 전 이름');
  await expect(role).toHaveValue('돌아와서 입력한 역할');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
});

for (const outcome of ['lands', 'is refused'] as const) {
  test(`a revert after a save that ${outcome} once the admin page was left discards the input in the browser copy too`, async ({ page }) => {
    let server: SiteMeta = fixtureProfile();
    const held = deferred();
    let saves = 0;
    let answered = false;
    await mockAdmin(page, async (route, profile) => {
      saves += 1;
      await held.promise;
      if (outcome === 'lands') {
        server = { ...server, ...profile };
        await route.fulfill({ json: { profile: server } });
      } else {
        await route.fulfill({ status: 400, json: { message: '거절된 저장' } });
      }
      answered = true;
    }, { reply: () => ({ profile: server, scope: 'admin' }) });
    const name = page.getByLabel('이름', { exact: true });
    const role = page.getByLabel('역할', { exact: true });
    await name.fill('떠나기 전 저장한 이름');
    await page.getByRole('button', { name: '소개 저장', exact: true }).click();
    await expect.poll(() => saves).toBe(1);
    await role.fill('저장 뒤 입력한 역할');
    const before = await page.evaluate(key => localStorage.getItem(key), cacheKey);

    // Out to the site and back while the save waits: the section opened again
    // writes the very same copy as the page that was left.
    await leaveAndReturn(page);
    await expect(role).toHaveValue('저장 뒤 입력한 역할');
    await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), cacheKey)).toBe(before);
    held.resolve();
    await expect.poll(() => answered).toBe(true);
    await page.evaluate(() => new Promise(done => setTimeout(done, 150)));

    // With nothing typed since, the revert discards the input both here and
    // in the browser copy: the page that was left wrote nothing there.
    await page.getByRole('button', { name: '되돌리기', exact: true }).click();
    const savedName = outcome === 'lands' ? '떠나기 전 저장한 이름' : fixtureProfile().name;
    await expect(role).toHaveValue(fixtureProfile().role);
    await expect(name).toHaveValue(savedName);
    await expect(page.getByText(recoveredNotice, { exact: true })).toHaveCount(0);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(name).toHaveValue(savedName);
    await expect(role).toHaveValue(fixtureProfile().role);
    await expect(page.getByText(recoveredNotice, { exact: true })).toHaveCount(0);
  });
}

test('an image upload that ends after the admin page was left leaves the input the profile opened since', async ({ page }) => {
  const held = deferred();
  let uploads = 0;
  let answered = false;
  await mockAdmin(page, async route => route.abort('failed'));
  await page.route(url => url.pathname === '/api/uploads', async route => {
    uploads += 1;
    await held.promise;
    await route.fulfill({ json: { url: '/uploads/late-avatar.webp', filename: 'late-avatar.webp' } });
    answered = true;
  });
  await page.locator('input[type="file"]').first().setInputFiles({
    name: 'avatar.png', mimeType: 'image/png', buffer: Buffer.from('not checked by the mock')
  });
  await expect.poll(() => uploads).toBe(1);

  // Out to the site and back while the upload waits; new input follows.
  await leaveAndReturn(page);
  const tagline = page.getByLabel('태그라인');
  await expect(tagline).toHaveValue(fixtureProfile().tagline);
  await tagline.fill('돌아와서 입력한 태그라인');
  held.resolve();
  await expect.poll(() => answered).toBe(true);
  await page.evaluate(() => new Promise(done => setTimeout(done, 150)));
  const stored = await storedCopy(page);
  expect(stored.draft.tagline).toBe('돌아와서 입력한 태그라인');
  expect(stored.draft.profileImage).toBe(fixtureProfile().profileImage);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(tagline).toHaveValue('돌아와서 입력한 태그라인');
  await expect(page.getByLabel('프로필 이미지 URL')).toHaveValue(fixtureProfile().profileImage);
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
});

test('a save still waiting on the server when the page reloads is recognised once it lands', async ({ page }) => {
  let server: SiteMeta = fixtureProfile();
  let waiting: SiteMeta | null = null;
  await mockAdmin(page, async (_route, profile) => {
    // Queued behind another write on the server: no reply before the reload.
    waiting = profile;
  }, { reply: () => ({ profile: server, scope: 'admin' }) });
  const name = page.getByLabel('이름', { exact: true });
  const role = page.getByLabel('역할', { exact: true });
  await name.fill('늦게 저장된 이름');
  await page.getByRole('button', { name: '소개 저장', exact: true }).click();
  await expect.poll(() => waiting?.name).toBe('늦게 저장된 이름');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('늦게 저장된 이름');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  // The queued save lands after the reload; more input follows.
  server = { ...server, ...(waiting as unknown as SiteMeta) };
  await role.fill('저장 뒤에 입력한 역할');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(name).toHaveValue('늦게 저장된 이름');
  await expect(role).toHaveValue('저장 뒤에 입력한 역할');
  await expect(page.getByText(recoveredNotice, { exact: true })).toBeVisible();
  await expect(page.getByText(outdatedNotice, { exact: true })).toHaveCount(0);
  const stored = await page.evaluate(key => JSON.parse(localStorage.getItem(key) ?? 'null'), cacheKey);
  expect(stored.base.name).toBe('늦게 저장된 이름');
  expect(stored.pending).toBeUndefined();
});
