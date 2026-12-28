import { expect, test, type Page } from '@playwright/test';

const newArticle = '/admin?section=posts&new=1';
const title = (page: Page) => page.getByRole('textbox', { name: '글 제목' });
const body = (page: Page) => page.getByRole('textbox', { name: '글 본문' });
const sheet = (page: Page) => page.getByRole('dialog', { name: '발행 설정' });

test.beforeEach(async ({ page }) => {
  const login = await page.request.post('/api/auth/login', {
    data: { password: process.env.ADMIN_PASSWORD || 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
});

test('pending tags survive shortcut cancellation and are sent once on save', async ({ page }) => {
  await page.goto(newArticle);
  await title(page).fill('태그 단축키');
  const tag = page.getByLabel('글 태그', { exact: true });
  await tag.fill('첫태그');
  await tag.press('Control+Enter');
  await expect(sheet(page).getByText('#첫태그')).toBeVisible();
  await sheet(page).getByText('취소', { exact: true }).click();
  await expect(page.getByText('#첫태그')).toBeVisible();
  await tag.fill('#두번째');
  await page.route('**/api/posts', route => route.fulfill({ status: 409, json: { message: '서버 충돌' } }));
  const outcome = page.waitForRequest(req => req.method() === 'POST' && req.url().endsWith('/api/posts'));
  await tag.press('Control+s');
  expect((await outcome).postDataJSON().tags).toEqual(['첫태그', '두번째']);
  await expect(page.getByText('#두번째')).toBeVisible();
});

test('custom URLs survive recovery and implicit dismissal protects sheet changes', async ({ page }) => {
  await page.goto(newArticle);
  await title(page).fill('처음 제목');
  const open = async () => {
    await page.getByTestId('post-publish-button').click();
    await sheet(page).getByText('고급 설정', { exact: true }).click();
  };
  const url = sheet(page).getByLabel('글 URL');
  await open();
  await url.fill('my-manual-url');
  page.once('dialog', prompt => prompt.dismiss());
  await page.keyboard.press('Escape');
  await expect(url).toHaveValue('my-manual-url');
  await sheet(page).getByText('편집기에 적용').click();
  await title(page).fill('새 제목');
  await expect(page.getByTestId('post-command-bar')).toContainText('이 기기에 임시 저장됨');
  page.once('dialog', prompt => prompt.accept());
  await page.reload();
  await page.getByRole('button', { name: '복구', exact: true }).click();
  await title(page).fill('복구 후 제목');
  await open();
  await expect(url).toHaveValue('my-manual-url');
  await sheet(page).getByLabel('글 목록 요약').fill('입력 중');
  page.once('dialog', prompt => prompt.accept());
  await page.mouse.click(3, 5);
  await expect(sheet(page)).toBeHidden();
  await expect(page.locator('#editor-summary')).toHaveValue('');
});

test('saved documents restore the caret and scroll only for matching content', async ({ page }) => {
  const lines = Array.from({ length: 90 }, (_, i) => `편집 위치 확인 ${i}`);
  const post = {
    id: 'position', slug: 'position', title: '긴 글', status: 'draft', category: '개발', summary: '', tags: [],
    updatedAt: '2026-09-01T00:00:00Z', publishedAt: '2026-09-01',
    contentHtml: lines.map(line => `<p>${line}</p>`).join('')
  };
  await page.route(url => url.pathname === '/api/posts', route => route.fulfill({ json: { posts: [post], total: 1 } }));
  const path = '/admin?section=posts&post=position';
  await page.goto(path);
  const line = body(page).getByText(lines[55], { exact: true });
  await line.evaluate(node => node.scrollIntoView({ block: 'center' }));
  await line.click({ position: { x: 4, y: 12 } });
  await page.keyboard.press('ArrowRight');
  const read = () => page.evaluate(() => {
    const selection = window.getSelection();
    return { scroll: Math.round(window.scrollY), text: selection?.anchorNode?.textContent, offset: selection?.anchorOffset };
  });
  const initial = await read();
  expect(initial.scroll).toBeGreaterThan(100);
  await page.reload();
  await expect.poll(read).toEqual(initial);
  await expect(page.getByTestId('post-command-bar')).not.toContainText('서버 저장 필요');
  post.contentHtml = '<p>새로운 본문</p>';
  await page.goto(path);
  await expect(body(page)).toHaveText('새로운 본문');
  await expect(body(page)).not.toBeFocused();
  expect((await read()).scroll).toBe(0);
});

test('mobile writing starts with folded navigation and expandable summary', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 740 });
  await page.goto(newArticle);
  await expect(body(page)).toBeVisible();
  await expect(page.getByRole('navigation', { name: '관리 메뉴' })).toBeHidden();
  await page.getByRole('button', { name: '관리 메뉴 열기' }).click();
  await expect(page.getByRole('navigation', { name: '관리 메뉴' })).toBeVisible();
  await page.getByRole('button', { name: '관리 메뉴 접기' }).click();
  await expect(page.locator('#editor-summary')).toBeHidden();
  await page.getByText('자동 요약', { exact: true }).click();
  await page.locator('#editor-summary').fill('수동 요약');
  await page.getByText('직접 쓴 요약').click();
  await expect(page.locator('#editor-summary')).toHaveValue('수동 요약');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
