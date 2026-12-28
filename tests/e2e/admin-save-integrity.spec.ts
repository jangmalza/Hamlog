import { expect, test, type Page } from '@playwright/test';
import type { Post, SiteMeta } from '../../src/types/blog';
import { PAST_SCHEDULE_MESSAGE } from '../../src/utils/postStatus';

// The password playwright.config.ts starts the server with comes first: every
// wrong guess counts toward the login limit (10 per 15 minutes), which a run
// of this file alone would otherwise use up. admin1234 covers a reused dev server.
const loginPasswords = Array.from(new Set([
  process.env.ADMIN_PASSWORD ?? 'e2e-password',
  'admin1234'
]));

async function login(page: Page) {
  await page.goto('/admin?section=posts&new=1');
  const title = page.getByPlaceholder('제목을 입력하세요');
  if (await title.isVisible().catch(() => false)) return;
  for (const password of loginPasswords) {
    const loggedIn = await page.evaluate(async candidate => (await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: candidate })
    })).ok, password);
    if (loggedIn) break;
  }
  await page.goto('/admin?section=posts&new=1');
  await expect(title).toBeVisible();
}

const paragraphDocument = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }]
});

async function createPost(page: Page, input: Record<string, unknown>) {
  return page.evaluate(async body => {
    const response = await fetch('/api/posts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw new Error(`create failed: ${response.status} ${await response.text()}`);
    return response.json();
  }, input) as Promise<Post>;
}

async function trashPost(page: Page, id: string) {
  await page.evaluate(async postId => {
    localStorage.removeItem(`hamlog_draft_${postId}`);
    localStorage.removeItem('hamlog_draft_new');
    await fetch(`/api/posts/${postId}`, { method: 'DELETE', credentials: 'include' });
  }, id);
}

/** datetime-local value for a time relative to now, in the browser's time zone. */
const localDateTime = (page: Page, offsetMs: number) => page.evaluate(offset => {
  const date = new Date(Date.now() + offset);
  const pad = (part: number) => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}, offsetMs);

test('clearing the cover image and SEO fields in the publish sheet is saved', async ({ page }) => {
  await login(page);
  const suffix = Date.now();
  const post = await createPost(page, {
    title: `대표 이미지 비우기 ${suffix}`,
    slug: `clear-cover-${suffix}`,
    summary: '대표 이미지와 검색 설정을 지운 뒤 저장하면 실제로 지워지는지 확인합니다.',
    category: '테스트',
    status: 'published',
    tags: [],
    contentJson: paragraphDocument('본문'),
    cover: '/uploads/e2e-cover.webp',
    seo: { title: '검색 제목', description: '검색 설명', canonicalUrl: 'https://example.com/a', keywords: ['키워드'] }
  });

  try {
    await page.goto(`/admin?section=posts&post=${post.id}`);
    await expect(page.getByPlaceholder('제목을 입력하세요')).toHaveValue(post.title);
    await page.getByTestId('post-publish-button').click();
    const dialog = page.getByRole('dialog', { name: '발행 설정' });
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: '대표 이미지 지우기' }).click();
    await dialog.getByText('고급 설정', { exact: true }).click();
    await dialog.getByRole('button', { name: /^검색 노출/ }).click();
    for (const label of ['SEO 제목', '설명', 'Canonical URL', '키워드 (선택)']) {
      await dialog.getByLabel(label, { exact: true }).fill('');
    }

    const [response] = await Promise.all([
      page.waitForResponse(res => res.url().includes(`/api/posts/${post.id}`) && res.request().method() === 'PUT'),
      dialog.getByRole('button', { name: '공개 발행' }).click()
    ]);
    const sent = response.request().postDataJSON() as Record<string, unknown>;
    expect(sent.cover).toBe('');
    expect(sent.seo).toEqual({});
    const saved = await response.json() as Post;
    expect(saved.cover).toBeUndefined();
    expect(saved.seo).toBeUndefined();

    const stored = await page.evaluate(async slug => (await fetch(`/api/posts/${slug}`, { credentials: 'include' })).json(), post.slug) as Post;
    expect(stored.cover).toBeUndefined();
    expect(stored.seo).toBeUndefined();
  } finally {
    await trashPost(page, post.id);
  }
});

test('save and publish shortcuts never change the selected text', async ({ page }) => {
  await login(page);
  const title = `단축키 본문 보호 ${Date.now()}`;
  await page.getByPlaceholder('제목을 입력하세요').fill(title);
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type('선택한 문장은 그대로 남아야 합니다');
  await page.keyboard.press('Control+a');

  const [created] = await Promise.all([
    page.waitForResponse(res => res.url().endsWith('/api/posts') && res.request().method() === 'POST'),
    page.keyboard.press('Control+Shift+S')
  ]);
  const post = await created.json() as Post;

  try {
    await expect(page.getByText('초안으로 저장되었습니다.')).toBeVisible();
    await expect(editor.locator('s, strike, del')).toHaveCount(0);
    expect(post.contentHtml ?? '').not.toMatch(/<s>|<del>|<strike>/);

    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+Enter');
    const dialog = page.getByRole('dialog', { name: '발행 설정' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await expect(editor.locator('p')).toHaveCount(1);
    await expect(editor.locator('p')).toHaveText('선택한 문장은 그대로 남아야 합니다');
    await expect(editor.locator('br:not(.ProseMirror-trailingBreak)')).toHaveCount(0);
    await expect(editor.locator('s, strike, del')).toHaveCount(0);
  } finally {
    await trashPost(page, post.id);
  }
});

/** YYYY-MM-DD of an instant in a time zone. */
const dayIn = (zone: string, instant: number) => new Intl.DateTimeFormat('en-CA', {
  timeZone: zone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(instant);

/**
 * A browser time zone whose calendar day differs from the site's for the next
 * few minutes, so the test shows which calendar the editor used. UTC-11 is a
 * day behind Seoul until 20:00 there, UTC+14 a day ahead from 19:00. The site
 * day must also stay the same meanwhile (the test compares dates taken a moment
 * apart), so in the minutes before the site's midnight the test waits.
 */
async function pickOtherDayZone(siteZone: string) {
  const margin = 5 * 60 * 1000;
  for (;;) {
    const now = Date.now();
    const zone = dayIn(siteZone, now) === dayIn(siteZone, now + margin)
      ? ['Pacific/Pago_Pago', 'Pacific/Kiritimati'].find(candidate => (
        [now, now + margin].every(instant => dayIn(candidate, instant) !== dayIn(siteZone, instant))
      ))
      : undefined;
    if (zone) return zone;
    test.setTimeout(test.info().timeout + 60_000);
    await new Promise(resolve => setTimeout(resolve, 30_000));
  }
}

test('a browser in another time zone than the site refuses a past schedule and dates a future one on the site calendar', async ({ browser, request }) => {
  // The expectations follow the server's site zone, whatever it is set to.
  const config = await (await request.get('/api/auth/config')).json() as { timeZone?: string };
  const siteZone = config.timeZone || 'Asia/Seoul';
  const context = await browser.newContext({ timezoneId: await pickOtherDayZone(siteZone) });
  const page = await context.newPage();
  try {
    await login(page);
    const newPostDate = dayIn(siteZone, Date.now());
    const browserDate = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    expect(browserDate).not.toBe(newPostDate);
    await page.getByPlaceholder('제목을 입력하세요').fill(`지난 예약 막기 ${Date.now()}`);
    await page.locator('.ProseMirror').first().click();
    await page.keyboard.type('예약 본문');

    const posts: string[] = [];
    page.on('request', sent => {
      if (sent.url().endsWith('/api/posts') && sent.method() === 'POST') posts.push(sent.url());
    });

    await page.getByTestId('post-publish-button').click();
    const dialog = page.getByRole('dialog', { name: '발행 설정' });
    // A new post starts on today's site date, not the browser's.
    await expect(dialog.locator('input[type="date"]')).toHaveValue(newPostDate);
    await dialog.getByRole('radio', { name: '예약' }).check();
    const schedule = dialog.locator('input[type="datetime-local"]');
    await schedule.fill(await localDateTime(page, -2 * 60 * 60 * 1000));
    await expect(dialog.locator('[data-quality-id="required-fields"]')).toContainText('예약 시간이 이미 지났습니다');
    await dialog.getByRole('button', { name: '예약 저장' }).click();
    await expect(dialog.getByRole('alert')).toContainText(PAST_SCHEDULE_MESSAGE);
    expect(posts).toHaveLength(0);

    const future = await localDateTime(page, 3 * 24 * 60 * 60 * 1000);
    await schedule.fill(future);
    const [created] = await Promise.all([
      page.waitForResponse(res => res.url().endsWith('/api/posts') && res.request().method() === 'POST'),
      dialog.getByRole('button', { name: '예약 저장' }).click()
    ]);
    const post = await created.json() as Post;
    try {
      expect(created.status()).toBe(201);
      expect(post.status).toBe('scheduled');
      // Readers see the schedule's day on the site calendar, and the editor sent
      // the same day the server stored.
      const scheduleDate = dayIn(siteZone, Date.parse(post.scheduledAt!));
      expect(post.publishedAt).toBe(scheduleDate);
      expect((created.request().postDataJSON() as Post).publishedAt).toBe(scheduleDate);
      await expect(page.getByText('예약 저장되었습니다.')).toBeVisible();
    } finally {
      await trashPost(page, post.id);
    }
  } finally {
    await context.close();
  }
});

test('a failed profile load shows the reload screen instead of an editable placeholder', async ({ page }) => {
  const profile: SiteMeta = {
    title: '서버의 실제 블로그', name: '작성자', role: '개발자', tagline: '태그라인',
    description: '소개 문장', location: '서울', profileImage: '/avatar.jpg',
    favicon: '/avatar.jpg', email: 'author@example.test', siteUrl: 'https://example.test',
    now: '지금', stack: [],
    social: { github: '', linkedin: '', twitter: '', instagram: '', threads: '', telegram: '' },
    display: {
      showProfileImage: true, showLocation: true, showEmail: true,
      showSocialLinks: true, showNow: true, showStack: true
    }
  };
  let failLoad = true;
  const saves: unknown[] = [];
  await page.addInitScript(cached => {
    localStorage.setItem('hamlog-admin-profile-draft', JSON.stringify(cached));
  }, { ...profile, title: '오래된 브라우저 사본' });
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/profile') {
      if (request.method() === 'PUT') {
        saves.push(request.postDataJSON());
        return route.fulfill({ json: { profile } });
      }
      return failLoad
        ? route.fulfill({ status: 502, contentType: 'text/html', body: '<html>Bad gateway</html>' })
        : route.fulfill({ json: { profile } });
    }
    if (path === '/api/auth/config') return route.fulfill({ json: { mode: 'password' } });
    if (path === '/api/auth/me') return route.fulfill({ json: { user: { role: 'admin' } } });
    if (path === '/api/posts') return route.fulfill({ json: { posts: [], total: 0 } });
    if (path === '/api/categories') return route.fulfill({ json: { categories: [], total: 0 } });
    return route.fulfill({ status: 404, json: { message: `Unmocked API: ${path}` } });
  });

  await page.goto('/admin?section=profile', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('소개 정보를 불러오지 못했습니다.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '소개 저장', exact: true })).toHaveCount(0);
  await expect(page.getByText('오래된 브라우저 사본')).toHaveCount(0);

  failLoad = false;
  await page.getByRole('button', { name: '다시 불러오기' }).click();
  await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveValue('서버의 실제 블로그');

  // After a server copy exists, a failed revert keeps the input on screen.
  await page.getByLabel('블로그 이름', { exact: true }).fill('편집 중인 제목');
  failLoad = true;
  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  await expect(page.getByText('소개 정보를 다시 불러오지 못해 입력한 내용을 그대로 두었습니다.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveValue('편집 중인 제목');
  expect(saves).toHaveLength(0);
});

test.describe('profile save and recovery', () => {
  // These cases PUT and restore the same server-side profile. Keep them on
  // one worker under --fully-parallel while retaining independent retries.
  test.describe.configure({ mode: 'default' });

  for (const { siteUrl, reply } of [
    { siteUrl: 'https://lost-reply.example/', reply: 'lost' },
    { siteUrl: 'https://lost-reply.example /', reply: 'lost' },
    { siteUrl: 'https://lost-reply.example /', reply: 'received' }
  ] as const) test(`a profile save that reached the server is recognised against what it stored, its reply ${reply} (site URL ${JSON.stringify(siteUrl)})`, async ({ page }) => {
    await login(page);
    const readProfile = () => page.evaluate(async () => (
      (await (await fetch('/api/profile', { credentials: 'include' })).json()).profile as Record<string, unknown>
    ));
    const original = await readProfile();
    try {
      await page.goto('/admin?section=profile', { waitUntil: 'domcontentloaded' });
      await expect(page.getByLabel('블로그 이름', { exact: true })).toHaveValue(String(original.title));
      // Input the server stores in its own form: trimmed, without the trailing
      // slash (or the spaces among trailing slashes).
      await page.getByLabel(/^사이트 주소/).fill(siteUrl);
      await page.getByLabel(/^태그라인/).fill('  응답을 잃은 태그라인  ');
      if (reply === 'lost') {
        await page.route('**/api/profile', async route => {
          if (route.request().method() !== 'PUT') return route.fallback();
          // The save reaches the server, which stores it; the reply is lost on the way back.
          await route.fetch();
          await route.abort('failed');
        });
      }
      const save = page.getByRole('button', { name: '소개 저장', exact: true });
      await save.click();
      await expect(save).toBeEnabled();
      if (reply === 'received') await expect(page.getByText('자기소개 정보가 저장되었습니다.', { exact: false })).toBeVisible();
      await page.unroute('**/api/profile');
      const stored = await readProfile();
      expect(stored.siteUrl).toBe('https://lost-reply.example');
      expect(stored.tagline).toBe('응답을 잃은 태그라인');
      await page.getByLabel('역할', { exact: true }).fill('응답을 잃은 뒤 입력한 역할');

      // The browser recognises the server's copy as what that save stored (or
      // the copy its reply carried), and reopens the input typed after it on top.
      await page.reload({ waitUntil: 'domcontentloaded' });
      await expect(page.getByLabel('역할', { exact: true })).toHaveValue('응답을 잃은 뒤 입력한 역할');
      await expect(page.getByText('저장하지 않은 입력을 이 브라우저에서 다시 열었습니다.', { exact: false })).toBeVisible();
      await expect(page.getByText('그사이 소개 정보가 바뀌어 열지 않았습니다.', { exact: false })).toHaveCount(0);
    } finally {
      await page.unroute('**/api/profile');
      const restored = await page.evaluate(async profile => (await fetch('/api/profile', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile)
      })).ok, original);
      expect(restored).toBe(true);
      await page.evaluate(() => localStorage.removeItem('hamlog-admin-profile-draft'));
    }
  });
});

test('a link card loads its preview through the admin API client', async ({ page }) => {
  await login(page);
  const previews: string[] = [];
  await page.route('**/api/preview?**', async route => {
    previews.push(route.request().url());
    await route.fulfill({ json: {
      url: 'https://example.com/article',
      title: '미리보기 제목',
      description: '미리보기 설명',
      image: '',
      domain: 'example.com'
    } });
  });

  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  // A space would close the slash menu, so search by one word.
  await page.keyboard.type('/카드');
  await expect(page.getByRole('button', { name: /링크 카드/ }).first()).toBeVisible();
  // Choosing it with Enter must not also confirm the prompt that Enter opens.
  await page.keyboard.press('Enter');
  const prompt = page.getByRole('dialog', { name: '링크 URL 입력' });
  await expect(prompt).toBeVisible();
  await expect(prompt.getByRole('textbox')).toBeFocused();
  await prompt.getByRole('textbox').fill('https://example.com/article');
  // An Enter that commits an IME composition (macOS sends one more afterwards) is not the confirm.
  await prompt.getByRole('textbox').evaluate(input => input.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', code: 'Enter', isComposing: true, bubbles: true, cancelable: true
  })));
  await expect(prompt).toBeVisible();
  expect(previews).toHaveLength(0);
  await prompt.getByRole('textbox').press('Enter');

  await expect(editor.getByText('미리보기 제목')).toBeVisible();
  expect(previews).toHaveLength(1);
  expect(new URL(previews[0]).searchParams.get('url')).toBe('https://example.com/article');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('Ctrl+Enter over an open slash menu opens the publish sheet and ends the menu', async ({ page }) => {
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type('/표');
  const menus = page.locator('[data-tippy-root]');
  await expect(menus).toHaveCount(1);

  await page.keyboard.press('Control+Enter');
  await expect(page.getByRole('dialog', { name: '발행 설정' })).toBeVisible();
  // The menu neither stays above the sheet nor runs its highlighted item.
  await expect(menus).toHaveCount(0);
  await expect(editor.locator('table')).toHaveCount(0);
  await expect(editor).toContainText('/표');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a shortcut pressed while an IME is composing still works', async ({ page }) => {
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type('한글');
  // Chromium on macOS reports Cmd+Enter on the last Hangul syllable as composing.
  const prevented = await editor.evaluate(element => !element.dispatchEvent(new KeyboardEvent('keydown', {
    key: 'Enter', code: 'Enter', ctrlKey: true, isComposing: true, bubbles: true, cancelable: true
  })));
  expect(prevented).toBe(true);
  await expect(page.getByRole('dialog', { name: '발행 설정' })).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('the publish sheet notices a schedule passing while it stays open', async ({ page }) => {
  await page.clock.install();
  await login(page);
  await page.getByPlaceholder('제목을 입력하세요').fill(`열어 둔 발행 설정 ${Date.now()}`);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('예약 본문');
  await page.getByTestId('post-publish-button').click();
  const dialog = page.getByRole('dialog', { name: '발행 설정' });
  await dialog.getByRole('radio', { name: '예약' }).check();
  await dialog.locator('input[type="datetime-local"]').fill(await localDateTime(page, 2 * 60 * 1000));
  await dialog.getByRole('button', { name: '완료 항목 보기' }).click();
  const required = dialog.locator('[data-quality-id="required-fields"]');
  await expect(required).not.toContainText('예약 시간이 이미 지났습니다');

  // Nobody touches the sheet while the scheduled minute goes by: it changes as that minute passes.
  const untilScheduled = await dialog.locator('input[type="datetime-local"]').evaluate(
    input => Date.parse((input as HTMLInputElement).value) - Date.now()
  );
  await page.clock.fastForward(untilScheduled + 500);
  await expect(required).toContainText('예약 시간이 이미 지났습니다');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a schedule timer that fires before the wall clock gets there checks again', async ({ page }) => {
  await page.clock.install();
  await login(page);
  await page.getByPlaceholder('제목을 입력하세요').fill(`되돌린 시계 ${Date.now()}`);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('예약 본문');
  await page.getByTestId('post-publish-button').click();
  const dialog = page.getByRole('dialog', { name: '발행 설정' });
  await dialog.getByRole('radio', { name: '예약' }).check();
  const input = dialog.locator('input[type="datetime-local"]');
  await input.fill(await localDateTime(page, 2 * 60 * 1000));
  await dialog.getByRole('button', { name: '완료 항목 보기' }).click();
  const required = dialog.locator('[data-quality-id="required-fields"]');
  await expect(required).not.toContainText('예약 시간이 이미 지났습니다');

  // The wall clock is set back 3 seconds; timers keep their remaining time, so
  // the one for the schedule fires while the wall clock is still before it.
  const paused = await page.evaluate(() => Date.now() + 1000);
  await page.clock.pauseAt(paused);
  const untilScheduled = await input.evaluate(field => Date.parse((field as HTMLInputElement).value) - Date.now());
  await page.clock.setSystemTime(paused - 3000);
  await page.clock.runFor(untilScheduled + 50);
  await expect(required).not.toContainText('예약 시간이 이미 지났습니다');
  // It checks again when the wall clock reaches the schedule.
  await page.clock.runFor(2_900);
  await expect(required).not.toContainText('예약 시간이 이미 지났습니다');
  await page.clock.runFor(100);
  await expect(required).toContainText('예약 시간이 이미 지났습니다');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a wall clock set forward past the schedule shows in the open sheet within 15 seconds', async ({ page }) => {
  await page.clock.install();
  await login(page);
  await page.getByPlaceholder('제목을 입력하세요').fill(`앞당긴 시계 ${Date.now()}`);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('예약 본문');
  await page.getByTestId('post-publish-button').click();
  const dialog = page.getByRole('dialog', { name: '발행 설정' });
  await dialog.getByRole('radio', { name: '예약' }).check();
  await dialog.locator('input[type="datetime-local"]').fill(await localDateTime(page, 10 * 60 * 1000));
  await dialog.getByRole('button', { name: '완료 항목 보기' }).click();
  const required = dialog.locator('[data-quality-id="required-fields"]');
  await expect(required).not.toContainText('예약 시간이 이미 지났습니다');

  // The wall clock jumps 15 minutes ahead (a corrected clock, a device that
  // slept); the timer for the schedule is still minutes away.
  const paused = await page.evaluate(() => Date.now() + 1000);
  await page.clock.pauseAt(paused);
  await page.clock.setSystemTime(paused + 15 * 60 * 1000);
  await page.clock.runFor(15_000);
  await expect(required).toContainText('예약 시간이 이미 지났습니다');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a reopened publish sheet checks a passed schedule in its first rendering', async ({ page }) => {
  await page.clock.install();
  await login(page);
  await page.getByPlaceholder('제목을 입력하세요').fill(`다시 연 발행 설정 ${Date.now()}`);
  await page.locator('.ProseMirror').first().click();
  await page.keyboard.type('예약 본문');
  await page.getByTestId('post-publish-button').click();
  const dialog = page.getByRole('dialog', { name: '발행 설정' });
  await dialog.getByRole('radio', { name: '예약' }).check();
  const time = await localDateTime(page, 2 * 60 * 1000);
  const input = dialog.locator('input[type="datetime-local"]');
  await input.fill(time);
  page.once('dialog', prompt => prompt.accept());
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // Cancellation restores the original fields. Entering the old time again
  // must use the new wall clock, even before the first interval fires.
  await page.clock.fastForward('03:00');
  await page.getByTestId('post-publish-button').click();
  await dialog.getByRole('radio', { name: '예약' }).check();
  await expect(input).toHaveValue('');
  await input.fill(time);
  await expect(dialog.locator('[data-quality-id="required-fields"]')).toContainText('예약 시간이 이미 지났습니다');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

// Chromium on macOS, Ctrl/Cmd+Enter on the last Hangul syllable: one composing
// keydown, then the IME commits the syllable to whatever has focus by then.
const composingModifierEnter = async (page: Page, syllable: string) => {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: syllable, selectionStart: 1, selectionEnd: 1 });
  await cdp.send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229, modifiers: 4
  });
  await cdp.send('Input.insertText', { text: syllable });
  await cdp.detach();
};

const documentBlocks = (page: Page) => page.locator('.ProseMirror').first().evaluate(element => {
  const editor = (element as HTMLElement & { editor: { getJSON: () => { content?: Array<{ type: string; attrs?: Record<string, string>; content?: Array<{ text?: string }> }> } } }).editor;
  return (editor.getJSON().content ?? []).map(node => (
    node.type === 'paragraph'
      ? `p:${(node.content ?? []).map(part => part.text ?? '').join('')}`
      : `${node.type}:${node.attrs?.source ?? node.attrs?.alt ?? ''}`
  ));
});

test('Ctrl/Cmd+Enter on a composing syllable confirms a prompt with that syllable, and only there', async ({ page }) => {
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  const menuItems = page.locator('[data-tippy-root] button');
  await editor.click();
  await page.keyboard.type('앞 문단');
  await page.keyboard.press('Enter');
  // Chosen with the keyboard, so each prompt hands focus back to the editor.
  await page.keyboard.type('/mermaid');
  await expect(menuItems.first()).toContainText('Mermaid');
  await page.keyboard.press('Enter');
  const mermaidPrompt = page.getByRole('dialog', { name: 'Mermaid 다이어그램 삽입' });
  const source = mermaidPrompt.getByRole('textbox');
  await expect(source).toBeFocused();
  await source.fill('flowchart LR\n  A --> ');
  await composingModifierEnter(page, '끝');
  await expect(mermaidPrompt).toBeHidden();
  // The syllable is in the diagram, not typed into the paragraph above as well.
  await expect.poll(() => documentBlocks(page)).toEqual(['p:앞 문단', 'mermaid:flowchart LR\n  A --> 끝']);

  // A new line under the first paragraph, for the image.
  await editor.locator('p').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/url');
  await expect(menuItems.first()).toContainText('이미지 URL');
  await page.keyboard.press('Enter');
  const urlPrompt = page.getByRole('dialog', { name: '이미지 URL 입력' });
  await urlPrompt.getByRole('textbox').fill('https://example.com/flow.png');
  await urlPrompt.getByRole('textbox').press('Enter');
  const altPrompt = page.getByRole('dialog', { name: '이미지 대체 텍스트' });
  await altPrompt.getByRole('textbox').fill('배포 흐름');
  await composingModifierEnter(page, '도');
  await expect(altPrompt).toBeHidden();
  await expect.poll(() => documentBlocks(page)).toContain('image:배포 흐름도');
  const blocks = await documentBlocks(page);
  expect(blocks).toContain('mermaid:flowchart LR\n  A --> 끝');
  // No paragraph got a syllable or the command text.
  const paragraphs = blocks.filter(block => block.startsWith('p:'));
  expect(paragraphs[0]).toBe('p:앞 문단');
  expect(paragraphs.slice(1).filter(text => text !== 'p:')).toEqual([]);
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a slash menu hidden by a click elsewhere no longer takes Enter', async ({ page }) => {
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  await editor.click();
  await page.keyboard.type('/표');
  const menus = page.locator('[data-tippy-root]');
  await expect(menus).toHaveCount(1);

  // A click elsewhere hides the menu; back in the text, Enter starts a new line.
  await page.getByPlaceholder('제목을 입력하세요').click();
  await expect(menus).toHaveCount(0);
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(editor.locator('table')).toHaveCount(0);
  await expect(editor.locator('p')).toHaveCount(2);
  await expect(editor.locator('p').first()).toHaveText('/표');

  // The same after closing a prompt that a menu item opened.
  await page.keyboard.type('/카드');
  await expect(menus).toHaveCount(1);
  await page.keyboard.press('Enter');
  const prompt = page.getByRole('dialog', { name: '링크 URL 입력' });
  await expect(prompt).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(prompt).toBeHidden();
  await expect(menus).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(prompt).toBeHidden();
  await expect(editor.locator('p')).toHaveCount(3);
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a click or drag in the text while the slash menu is open lands where it was made', async ({ page }) => {
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  const menus = page.locator('[data-tippy-root]');
  const paragraphs = editor.locator('p');
  // The point between two characters of a paragraph's text (which the
  // suggestion wraps in a span while it is active).
  const caretPoint = (paragraph: number, offset: number) => editor.evaluate((root, [index, at]) => {
    const walker = document.createTreeWalker(root.querySelectorAll('p')[index], NodeFilter.SHOW_TEXT);
    let left = at;
    let text = walker.nextNode() as Text;
    while (left > text.data.length) {
      left -= text.data.length;
      text = walker.nextNode() as Text;
    }
    const range = document.createRange();
    range.setStart(text, left);
    range.setEnd(text, left);
    const rect = range.getBoundingClientRect();
    return { x: rect.left + 0.5, y: rect.top + rect.height / 2 };
  }, [paragraph, offset] as const);
  // The menu is on screen exactly while the suggestion is active.
  const expectMenuMatchesSuggestion = async () => {
    const active = await editor.locator('.suggestion').count();
    await expect(menus).toHaveCount(active > 0 ? 1 : 0);
  };

  await editor.click();
  await page.keyboard.type('abcdefghij klmnopqrst');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/표');
  await expect(menus).toHaveCount(1);

  // A drag in the first line selects what it covers.
  const dragFrom = await caretPoint(0, 2);
  const dragTo = await caretPoint(0, 8);
  await page.mouse.move(dragFrom.x, dragFrom.y);
  await page.mouse.down();
  await page.mouse.move(dragTo.x, dragTo.y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString())).toBe('cdefgh');
  await expect(menus).toHaveCount(0);
  await expectMenuMatchesSuggestion();

  // Back at the end of the slash text, its menu shows again.
  const slashEnd = await caretPoint(1, 2);
  await page.mouse.click(slashEnd.x, slashEnd.y);
  await expect(menus).toHaveCount(1);
  await expectMenuMatchesSuggestion();

  // A click inside the slash text keeps a visible menu and puts the caret there.
  const insideSlash = await caretPoint(1, 1);
  await page.mouse.click(insideSlash.x, insideSlash.y);
  await expectMenuMatchesSuggestion();
  await page.keyboard.type('Y');
  await expect(paragraphs.nth(1)).toHaveText('/Y표');
  await expectMenuMatchesSuggestion();

  // A click in another line moves the caret there; typing goes where it was clicked.
  const between = await caretPoint(0, 5);
  await page.mouse.click(between.x, between.y);
  await expect(menus).toHaveCount(0);
  await page.keyboard.type('X');
  await expect(paragraphs.nth(0)).toHaveText('abcdeXfghij klmnopqrst');
  await expect(paragraphs.nth(1)).toHaveText('/Y표');
  await expect(editor.locator('table')).toHaveCount(0);
  await expectMenuMatchesSuggestion();
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});
interface EditorHandle {
  commands: { setContent: (content: unknown) => boolean; focus: (position?: 'end') => boolean };
}
// editor.commands is read anew for each command: it carries one transaction.
// Tiptap focuses on the next frame, so typing waits for the focus.
const setEditorContent = async (page: Page, content: unknown) => {
  const view = page.locator('.ProseMirror').first();
  await view.evaluate((element, doc) => {
    const { editor } = element as HTMLElement & { editor: EditorHandle };
    editor.commands.setContent(doc);
    editor.commands.focus('end');
  }, content);
  await expect(view).toBeFocused();
};
const onePixelPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test('a press on a field inside a node view ends the slash menu; the page scrollbar does not', async ({ page }) => {
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  const menus = page.locator('[data-tippy-root]');
  await setEditorContent(page, { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '첫 문단' }] },
    { type: 'image', attrs: { src: onePixelPng, alt: '', dataWidth: '10%' } },
    { type: 'paragraph' }
  ] });
  await page.keyboard.type('/표');
  await expect(menus).toHaveCount(1);

  // A press on the page scrollbar lands on the root element, past its client area.
  await page.evaluate(() => {
    const root = document.documentElement;
    root.dispatchEvent(new PointerEvent('pointerdown', {
      bubbles: true, cancelable: true, pointerType: 'mouse', isPrimary: true, clientX: root.clientWidth + 4, clientY: 200
    }));
  });
  await expect(menus).toHaveCount(1);

  // The caption field keeps the keys typed into it from the menu.
  const caption = page.getByLabel('이미지 캡션');
  await caption.click();
  await expect(menus).toHaveCount(0);
  await expect(editor.locator('.suggestion')).toHaveCount(0);
  await caption.pressSequentially('캡션');
  await caption.press('Enter');
  await expect(caption).toHaveValue('캡션');
  await expect(editor.locator('table')).toHaveCount(0);
  await expect(editor.locator('p').last()).toHaveText('/표');
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a press on a block hides the slash menu until the caret is back after the slash; a press that leaves the focus elsewhere ends it', async ({ page }) => {
  // The video's own page is served here, not fetched from the network.
  await page.route(url => /(^|\.)youtube(-nocookie)?\.com$/.test(url.hostname), route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><body style="margin:0;height:100vh">video</body>'
  }));
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  const menus = page.locator('[data-tippy-root]');
  const lastLine = editor.locator('p').last();
  const clickAfterSlash = async (options?: { button: 'right' }) => {
    const point = await lastLine.evaluate(line => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      let text: Text | null = null;
      for (let node = walker.nextNode(); node; node = walker.nextNode()) text = node as Text;
      const range = document.createRange();
      range.setStart(text!, text!.data.length);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + 0.5, y: rect.top + rect.height / 2 };
    });
    await page.mouse.click(point.x, point.y, options);
  };

  // A click on an item runs it, whether its button takes the focus meanwhile
  // (Chromium) or the editor loses it to the page (Safari, Firefox on macOS).
  for (const buttonTakesFocus of [true, false]) {
    await setEditorContent(page, { type: 'doc', content: [{ type: 'paragraph' }] });
    await page.keyboard.type('/표');
    if (!buttonTakesFocus) {
      await page.evaluate(() => document.addEventListener('mousedown', event => {
        event.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur();
      }, { capture: true, once: true }));
    }
    await menus.getByRole('button').filter({ hasText: '표' }).first().click();
    await expect(editor.locator('table')).toHaveCount(1);
    await expect(menus).toHaveCount(0);
    await expect(editor.getByText('/표')).toHaveCount(0);
  }

  // An item chosen with the keys runs too, even after a press in the editor
  // that ended without a click of its own, such as a right click at the caret.
  await setEditorContent(page, { type: 'doc', content: [{ type: 'paragraph' }] });
  await page.keyboard.type('/표');
  await expect(menus).toHaveCount(1);
  await clickAfterSlash({ button: 'right' });
  await expect(menus).toHaveCount(1);
  await menus.getByRole('button').filter({ hasText: '표' }).first().focus();
  await page.keyboard.press('Enter');
  await expect(editor.locator('table')).toHaveCount(1);
  await expect(menus).toHaveCount(0);
  await expect(editor.getByText('/표')).toHaveCount(0);

  // The image becomes selected, whether the press is on the picture or on a
  // label under it, which hides the menu; a click straight back after '/표'
  // shows it again, and Enter runs it.
  await setEditorContent(page, { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '첫 문단' }] },
    { type: 'image', attrs: { src: onePixelPng, alt: '', dataWidth: '30%' } },
    { type: 'paragraph' }
  ] });
  await page.keyboard.type('/표');
  await expect(menus).toHaveCount(1);
  await editor.getByText('캡션', { exact: true }).click();
  await expect(menus).toHaveCount(0);
  await clickAfterSlash();
  await expect(menus).toHaveCount(1);
  await editor.locator('img').first().click();
  await expect(menus).toHaveCount(0);
  await clickAfterSlash();
  await expect(menus).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect(editor.locator('table')).toHaveCount(1);
  await expect(editor.getByText('/표')).toHaveCount(0);

  // A press that moves a few pixels on a formula is a drag to ProseMirror,
  // which then leaves the focus on the formula: the menu ends.
  await setEditorContent(page, { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '식 ' }, { type: 'math', attrs: { latex: 'x^2' } }] },
    { type: 'paragraph' }
  ] });
  await page.keyboard.type('/표');
  await expect(menus).toHaveCount(1);
  const formula = editor.locator('.math-node').first();
  const box = await formula.boundingBox();
  const from = { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 6, from.y, { steps: 3 });
  await page.mouse.up();
  await expect(formula).toBeFocused();
  await expect(menus).toHaveCount(0);
  await expect(editor.locator('.suggestion')).toHaveCount(0);

  // A press that begins on a link card or on an empty image's placeholder
  // leaves the focus there, wherever it is let go: outside the editor, its
  // click lands on the element that holds both ends. The menu ends either way.
  // A link card's thumbnail starts no drag of its own: dropped in the text,
  // it would come back as a copy of the image. Let go on the card itself, the
  // press clicks the card, yet a drag does not open its link.
  await page.context().route('https://images.example/**', route => route.fulfill({
    contentType: 'image/png',
    body: Buffer.from(onePixelPng.split(',')[1], 'base64')
  }));
  await page.context().route('https://example.com/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>예시 글</title>'
  }));
  let openedTabs = 0;
  page.context().on('page', () => { openedTabs += 1; });
  const linkCard = (image: string) => ({ type: 'linkCard', attrs: {
    url: 'https://example.com/article', title: '예시 글', description: '설명', image, domain: 'example.com'
  } });
  const pressOutward = [
    { block: linkCard(''), press: 'a p', to: 'beside the editor' },
    { block: linkCard('https://images.example/thumb.png'), press: 'a img', to: 'the first line' },
    { block: linkCard('https://images.example/thumb.png'), press: 'a img', to: 'the card' },
    { block: linkCard(''), press: 'a p', to: 'the card' },
    { block: { type: 'image', attrs: { src: '' } }, press: 'div[role=button]', to: 'beside the editor' }
  ] as const;
  for (const { block, press, to } of pressOutward) {
    await setEditorContent(page, { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: '첫 문단입니다 여기에 놓습니다' }] },
      block,
      { type: 'paragraph' }
    ] });
    await page.keyboard.type('/표');
    await expect(menus).toHaveCount(1);
    const pressed = await editor.locator(press).first().boundingBox();
    const start = { x: (pressed?.x ?? 0) + Math.min(30, (pressed?.width ?? 0) / 2), y: (pressed?.y ?? 0) + (pressed?.height ?? 0) / 2 };
    const editorBox = await editor.boundingBox();
    const end = to === 'beside the editor'
      ? { x: (editorBox?.x ?? 0) + (editorBox?.width ?? 0) + 40, y: start.y }
      : await editor.locator(to === 'the card' ? 'a p' : 'p').nth(to === 'the card' ? 1 : 0).evaluate(line => {
        const rect = line.getBoundingClientRect();
        return { x: rect.left + 40, y: rect.top + rect.height / 2 };
      });
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 8 });
    await page.mouse.up();
    await expect(menus).toHaveCount(0);
    await expect(editor.locator('.suggestion')).toHaveCount(0);
    expect(await editor.evaluate(element => (
      element as HTMLElement & { editor: { getJSON: () => { content: { type: string }[] } } }
    ).editor.getJSON().content.map(node => node.type))).toEqual(['paragraph', block.type, 'paragraph']);
    expect(openedTabs).toBe(0);
  }
  // A click on the card, with no drag, goes on to open its link.
  await setEditorContent(page, { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '첫 문단' }] },
    linkCard(''),
    { type: 'paragraph' }
  ] });
  const opened = page.context().waitForEvent('page');
  await editor.locator('a p').first().click();
  const tab = await opened;
  await tab.waitForURL('https://example.com/article');
  await tab.close();
  expect(openedTabs).toBe(1);
  // A press that went further than a few pixels is a drag, even let go
  // back where it began.
  const titleBox = await editor.locator('a p').first().boundingBox();
  const pressAt = { x: (titleBox?.x ?? 0) + Math.min(30, (titleBox?.width ?? 0) / 2), y: (titleBox?.y ?? 0) + (titleBox?.height ?? 0) / 2 };
  await page.mouse.move(pressAt.x, pressAt.y);
  await page.mouse.down();
  await page.mouse.move(pressAt.x + 60, pressAt.y, { steps: 6 });
  await page.mouse.move(pressAt.x + 2, pressAt.y, { steps: 6 });
  await page.mouse.up();
  await page.evaluate(() => new Promise(done => setTimeout(done, 300)));
  expect(openedTabs).toBe(1);
  // A drag that starts inside the card is called off: Firefox starts one
  // there once the card is selected, and its drop would paste a copy of it.
  const dragGoesOn = await editor.locator('a p').first().evaluate(element => {
    const event = new DragEvent('dragstart', { bubbles: true, cancelable: true });
    element.dispatchEvent(event);
    return !event.defaultPrevented;
  });
  expect(dragGoesOn).toBe(false);
  // So does Enter on the card, even after a press on it that was let go
  // beside the editor, with no click on the card.
  const title = await editor.locator('a p').first().boundingBox();
  const titleCenter = { x: (title?.x ?? 0) + Math.min(30, (title?.width ?? 0) / 2), y: (title?.y ?? 0) + (title?.height ?? 0) / 2 };
  const editorRight = await editor.evaluate(element => element.getBoundingClientRect().right);
  await page.mouse.move(titleCenter.x, titleCenter.y);
  await page.mouse.down();
  await page.mouse.move(editorRight + 40, titleCenter.y, { steps: 8 });
  await page.mouse.up();
  expect(openedTabs).toBe(1);
  const openedByKey = page.context().waitForEvent('page');
  await editor.locator('a').first().focus();
  await page.keyboard.press('Enter');
  const keyTab = await openedByKey;
  await keyTab.waitForURL('https://example.com/article');
  await keyTab.close();
  expect(openedTabs).toBe(2);

  // A press on a video lands in the video's own page, where the keys go from
  // then on: the menu ends, and nothing typed reaches the text.
  await setEditorContent(page, { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '첫 문단' }] },
    { type: 'youtube', attrs: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } },
    { type: 'paragraph' }
  ] });
  await page.keyboard.type('/표');
  await expect(menus).toHaveCount(1);
  await editor.locator('iframe').first().click();
  await expect(menus).toHaveCount(0);
  await expect(editor.locator('.suggestion')).toHaveCount(0);
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await expect(lastLine).toHaveText('/표');
  await expect(editor.locator('table')).toHaveCount(0);
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
});

test('a tap on a link card opens its link, even when the finger slid a little', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  await context.route('https://example.com/**', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><title>예시 글</title>'
  }));
  const page = await context.newPage();
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  await setEditorContent(page, { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: '첫 문단' }] },
    { type: 'linkCard', attrs: {
      url: 'https://example.com/article', title: '예시 글', description: '설명', image: '', domain: 'example.com'
    } },
    { type: 'paragraph' }
  ] });
  const title = await editor.locator('a p').first().boundingBox();
  const start = { x: (title?.x ?? 0) + Math.min(30, (title?.width ?? 0) / 2), y: (title?.y ?? 0) + (title?.height ?? 0) / 2, radiusX: 1, radiusY: 1 };
  // Chromium on a desktop takes a finger that slides up to 15 px as a tap; past
  // 12 px it sends the tap's mouse events and click where the finger lifts.
  const cdp = await context.newCDPSession(page);
  const opened = context.waitForEvent('page');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (const slide of [7, 13]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ ...start, x: start.x + slide }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const tab = await opened;
  await tab.waitForURL('https://example.com/article');
  await tab.close();
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
  await context.close();
});

test('a finger sliding from beside the editor scrolls without ending the slash menu; a tap ends it', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 1180, height: 820 } });
  const page = await context.newPage();
  await login(page);
  const editor = page.locator('.ProseMirror').first();
  const menus = page.locator('[data-tippy-root]');
  await setEditorContent(page, { type: 'doc', content: [
    ...Array.from({ length: 6 }, (_, index) => ({ type: 'paragraph', content: [{ type: 'text', text: `줄 ${index}` }] })),
    { type: 'paragraph' }
  ] });
  // With no search yet the menu lists every command, past the bottom of the screen.
  await page.keyboard.type('/');
  await expect(menus).toHaveCount(1);
  const besideEditor = async () => {
    const box = await editor.boundingBox();
    const point = { x: Math.max(10, (box?.x ?? 0) - 60), y: 500 };
    const outside = await page.evaluate(({ x, y }) => {
      const element = document.elementFromPoint(x, y);
      return Boolean(element) && !document.querySelector('.ProseMirror')?.contains(element) && !element?.closest('[data-tippy-root]');
    }, point);
    expect(outside).toBe(true);
    return point;
  };

  const cdp = await context.newCDPSession(page);
  const start = await besideEditor();
  const scrolledFrom = await page.evaluate(() => window.scrollY);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] });
  for (let step = 1; step <= 8; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x, y: start.y - step * 30 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(scrolledFrom);
  await expect(menus).toHaveCount(1);
  await expect(editor.locator('.suggestion')).toHaveCount(1);

  // Tap where the page has come to rest, beside the editor again.
  await expect.poll(() => page.evaluate(() => new Promise<boolean>(resolve => {
    const from = window.scrollY;
    window.setTimeout(() => resolve(window.scrollY === from), 150);
  }))).toBe(true);
  const tap = await besideEditor();
  await page.touchscreen.tap(tap.x, tap.y);
  await expect(menus).toHaveCount(0);
  await expect(editor.locator('.suggestion')).toHaveCount(0);

  // A finger that moves a little before it lifts is a tap or a scroll as the
  // browser decides (Chromium on a desktop takes up to 15 px as a tap): a tap,
  // which it follows with a click, ends the menu; a scroll keeps it.
  await setEditorContent(page, { type: 'doc', content: [
    ...Array.from({ length: 6 }, (_, index) => ({ type: 'paragraph', content: [{ type: 'text', text: `줄 ${index}` }] })),
    { type: 'paragraph' }
  ] });
  await page.keyboard.type('/');
  await expect(menus).toHaveCount(1);
  const wobble = await besideEditor();
  await page.evaluate(() => {
    const seen = { tap: false, scroll: false };
    Object.assign(window, { wobble: seen });
    document.addEventListener('click', () => { seen.tap = true; }, { capture: true, once: true });
    document.addEventListener('pointercancel', () => { seen.scroll = true; }, { capture: true, once: true });
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [wobble] });
  for (let step = 1; step <= 3; step += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: wobble.x, y: wobble.y + step * 4 }] });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const seenAs = () => page.evaluate(() => {
    const { wobble: seen } = window as Window & { wobble?: { tap: boolean; scroll: boolean } };
    return seen?.tap ? 'tap' : seen?.scroll ? 'scroll' : 'nothing yet';
  });
  await expect.poll(seenAs).not.toBe('nothing yet');
  await expect(menus).toHaveCount(await seenAs() === 'tap' ? 0 : 1);
  await page.evaluate(() => localStorage.removeItem('hamlog_draft_new'));
  await context.close();
});
