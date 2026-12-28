import { expect, test, type Page } from '@playwright/test';

// Exercise the space occupied by a classic vertical scrollbar in headless Chromium.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

const categories = [
  { id: 'cloud', name: '클라우드', parentId: null, order: 0 },
  { id: 'child', name: 'AWS', parentId: 'cloud', order: 0 },
  { id: 'servers', name: '리눅스', parentId: null, order: 1 },
  { id: 'default', name: '미분류', parentId: null, order: 2 }
];
const posts = [
  { id: 'p1', title: '공개 글', category: '클라우드', originalCategory: '클라우드', published: true, publishedAt: '2026-10-01' },
  { id: 'p2', title: '개인 초안', category: 'AWS', originalCategory: 'AWS', published: false, publishedAt: '2026-10-02' }
];
const open = async (page: Page, articles = posts) => {
  const login = await page.request.post('/api/auth/login', { data: { password: process.env.ADMIN_PASSWORD || 'e2e-password' } });
  expect(login.ok()).toBe(true);
  await page.route('**/api/categories/manage', route => route.fulfill({ json: { version: 'original', categories, posts: articles } }));
  await page.goto('/admin?section=categories');
  await expect(page.getByRole('heading', { name: '카테고리 관리' })).toBeVisible();
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.describe('category selection layout', () => {
  const articles = Array.from({ length: 6 }, (_, i) => ({ ...posts[0], id: String(i), title: `공개 글 ${i}` }));
  const measure = (page: Page) => page.evaluate(() => {
    const rect = (selector: string) => {
      const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
      return { x, y, width, height };
    };
    return {
      scroll: window.scrollY,
      height: document.documentElement.scrollHeight,
      list: rect('.ct-row'),
      panel: rect('.ct-editor'),
      recent: rect('.ct-recent-list')
    };
  });

  test('switching between full, empty and default categories keeps the page and recent rows in place', async ({ page }) => {
    await open(page, articles);
    await expect(page.locator('.ct-recent')).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('html')).toHaveCSS('scrollbar-gutter', 'stable');
    for (const [width, height] of [[1366, 768], [1280, 640]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      const before = await measure(page);
      expect(before.scroll).toBeGreaterThan(0);
      for (const name of ['리눅스', '미분류', '클라우드']) {
        await page.locator('.ct-name-button').filter({ hasText: name }).click();
        await expect(page.locator('.ct-editor h2')).toHaveText(name);
        await expect(page.locator('.ct-recent')).toHaveCount(name === '클라우드' ? 4 : 0);
        expect(await measure(page)).toEqual(before);
      }
    }
  });

  test('mobile detail sheets keep the same height and recent section across categories', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await open(page, articles);
    await button(page, '클라우드').click();
    await expect(page.locator('.ct-recent')).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    const before = await measure(page);
    for (const name of ['리눅스', '미분류']) {
      await page.keyboard.press('Escape');
      await page.locator('.ct-name-button').filter({ hasText: name }).click();
      await expect(page.locator('.ct-editor h2')).toHaveText(name);
      expect(await measure(page)).toEqual(before);
    }
  });
});

test('category detail guards unsaved input and stale versions, and the preview counts public posts', async ({ page }) => {
  await open(page);
  const field = page.getByLabel('이름', { exact: true });
  await field.fill('다른 이름');
  page.once('dialog', d => d.dismiss());
  await button(page, '리눅스').click();
  await expect(field).toHaveValue('다른 이름');
  page.once('dialog', d => d.dismiss());
  await button(page, '새로고침').click();
  await expect(field).toHaveValue('다른 이름');
  await page.route('**/api/categories/cloud', route => {
    expect(route.request().headers()['if-match']).toBe('"original"');
    return route.fulfill({ status: 409, json: { message: '다른 탭에서 변경됐습니다.' } });
  });
  await button(page, '변경 저장').click();
  await expect(page.getByRole('alert')).toContainText('다른 탭');
  await expect(field).toHaveValue('다른 이름');
  await button(page, '취소').click();
  await button(page, '공개 미리보기').click();
  const preview = page.getByRole('dialog');
  await expect(preview.getByRole('button', { name: /전체 글/ })).toContainText('1');
  await preview.getByText('닫기', { exact: true }).click();
  await button(page, '클라우드 관련 글 2개 보기').click();
  await expect(page).toHaveURL(/section=posts.*descendants=1/);
  expect(new URL(page.url()).searchParams.get('category')).toBe('클라우드');
});

test('category tree filters paths, expands and folds all, and excludes invalid merge targets', async ({ page }) => {
  await open(page);
  await button(page, '모두 접기').click();
  await expect(button(page, 'AWS')).toHaveCount(0);
  await page.getByLabel('카테고리 검색').fill('클라우드');
  await expect(page.locator('.ct-name-button').filter({ hasText: 'AWS' })).toBeVisible();
  await page.getByLabel('카테고리 검색').clear();
  await button(page, '모두 펼치기').click();
  await expect(button(page, 'AWS')).toBeVisible();
  await button(page, '일괄 작업').click();
  await page.getByLabel('클라우드 선택').check();
  await page.getByLabel('리눅스 선택').check();
  await button(page, '선택 병합').click();
  const modal = page.getByRole('dialog');
  await expect(modal.locator('option')).toHaveText(['대상 선택', '미분류']);
  await modal.locator('select').selectOption('default');
  await expect(modal).toContainText('하위 카테고리 1개는 최상위로 이동합니다.');
  await expect(modal).toContainText('영향받는 글 1편');
  await modal.getByText('취소', { exact: true }).click();
  await button(page, '선택 글 이동').click();
  await expect(modal).toContainText('카테고리와 하위 구조는 그대로 남습니다.');
});

test('mobile category editor and creation form fit a 320px viewport', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page);
  await button(page, 'AWS').click();
  const modal = page.getByRole('dialog', { name: '카테고리 상세' });
  await expect(modal.getByLabel('이름', { exact: true })).toHaveValue('AWS');
  await modal.getByText('하위 추가').click();
  await expect(modal.getByLabel('상위 카테고리')).toHaveValue('child');
  await modal.getByLabel('이름', { exact: true }).fill('가상 서버');
  await expect(modal.getByRole('button', { name: '추가', exact: true })).toBeInViewport();
  expect(await modal.evaluate(e => e.scrollWidth <= e.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  page.once('dialog', d => d.dismiss());
  await page.keyboard.press('Escape');
  await expect(modal.getByLabel('이름', { exact: true })).toHaveValue('가상 서버');
  await modal.getByText('취소', { exact: true }).click();
  await expect(modal).toBeHidden();
});
