import { expect, test, type Page } from '@playwright/test';

const posts = ['첫 글', '두 번째 글', '세 번째 글', '마지막 글'].map((title, index) => ({
  id: 'post-' + index, title, category: index === 3 ? '기타' : '개발', featured: true,
  publishedAt: '2024-01-0' + (4 - index), status: 'published', slug: 'entry-' + index, summary: '본문 요약'
}));
const categories = [{ id: 'dev', name: '개발' }, { id: 'other', name: '기타' }];

async function openEditor(page: Page, conflict = false) {
  const login = await page.request.post('/api/auth/login', {
    data: { password: process.env.ADMIN_PASSWORD ?? 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  const orders: Record<string, { ids: string[]; pinned: number }> = {};
  let version = 'v1';
  await page.route('**/api/posts/manage/order', route => {
    if (route.request().method() === 'PUT') {
      if (conflict) return route.fulfill({ status: 409, json: { message: '다른 탭에서 순서가 변경됐습니다.' } });
      const body = route.request().postDataJSON();
      expect(body.version).toBe(version);
      if (body.order) orders[body.scope] = body.order;
      else delete orders[body.scope];
      version += '-saved';
    }
    return route.fulfill({ json: { posts, categories, orders, version } });
  });
  await page.goto('/admin?section=posts');
  await page.getByRole('button', { name: '순서 편집' }).click();
  await expect(page.locator('.po-row')).toHaveCount(4);
  return orders;
}

test('reorders by drag, rank and keyboard, saves each scope independently and resets pins', async ({ page }) => {
  const orders = await openEditor(page);
  const rows = page.locator('.po-row h3');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const grips = page.locator('.po-grip');
  const start = (await grips.first().boundingBox())!;
  const end = (await grips.nth(2).boundingBox())!;
  await page.mouse.move(start.x + 12, start.y + 20);
  await page.mouse.down();
  await page.mouse.move(end.x + 12, end.y + 20, { steps: 10 });
  await page.mouse.up();
  await expect(rows).toHaveText(['두 번째 글', '세 번째 글', '첫 글', '마지막 글']);
  await button('되돌리기').click();
  await expect(rows.first()).toHaveText('첫 글');
  await page.getByLabel('마지막 글 순번').selectOption('0');
  await button('최신순으로 초기화').click();
  await button('초기화').click();
  await expect(button('변경 저장')).toBeDisabled();
  await button('되돌리기').click();
  await expect(rows.first()).toHaveText('마지막 글');
  await grips.nth(2).press('ArrowUp');
  await page.getByRole('switch', { name: '세 번째 글 상단 고정' }).click();
  await expect(rows).toHaveText(['세 번째 글', '마지막 글', '두 번째 글', '첫 글']);
  await button('미리보기').click();
  await expect(page.getByRole('dialog').locator('h3')).toHaveText(await rows.allTextContents());
  await page.keyboard.press('Escape');
  expect(orders).toEqual({});
  await button('카테고리별').click();
  await page.getByLabel('카테고리 선택').selectOption('dev');
  await expect(rows).toHaveCount(3);
  await page.getByLabel('첫 글 순번').selectOption('2');
  await button('변경 저장').click();
  await expect(page.getByText('개발 순서를 저장했습니다.')).toBeVisible();
  await page.locator('.po-tabs button').first().click();
  await button('변경 저장').click();
  await expect(page.getByText('전체 글 순서를 저장했습니다.')).toBeVisible();
  expect(orders).toEqual({
    'category:dev': { ids: ['post-1', 'post-2', 'post-0'], pinned: 0 },
    home: { ids: ['post-2', 'post-3', 'post-1', 'post-0'], pinned: 1 }
  });
  await page.reload();
  await expect(rows.first()).toHaveText('세 번째 글');
  await button('최신순으로 초기화').click();
  await button('초기화').click();
  await expect(rows.first()).toHaveText('첫 글');
  await button('변경 저장').click();
  await expect(page.getByText('전체 글 순서를 저장했습니다.')).toBeVisible();
  expect(Object.keys(orders)).toEqual(['category:dev']);
});

test('mobile previews three recommendations and retains changes on conflicts and cancelled navigation', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await openEditor(page, true);
  await page.locator('.po-tabs button').last().click();
  await page.getByRole('switch', { name: '마지막 글 상단 고정' }).click();
  await page.getByText('미리보기', { exact: true }).click();
  await expect(page.locator('.po-preview h3')).toHaveText(['마지막 글', '첫 글', '두 번째 글']);
  await page.getByRole('button', { name: '닫기' }).click();
  await page.getByText('변경 저장').click();
  await expect(page.getByRole('alert')).toContainText('다른 탭에서');
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByText('글 목록', { exact: true }).click();
  await expect(page.locator('.po-row h3').first()).toHaveText('마지막 글');
  await expect(page.getByText('변경 저장')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('readers see custom home, featured and category orders without changing popularity', async ({ page }) => {
  await page.route('**/api/categories', route => route.fulfill({ json: { categories } }));
  await page.route('**/api/posts?summary=true', route => route.fulfill({ json: {
    posts: posts.map((post, i) => ({ ...post, views: (i + 1) * 10 })),
    total: posts.length,
    orders: {
      home: { ids: ['post-1', 'post-0', 'post-3', 'post-2'], pinned: 1 },
      featured: { ids: ['post-0', 'post-2', 'post-1', 'post-3'], pinned: 0 },
      'category:dev': { ids: ['post-2', 'post-0', 'post-1'], pinned: 0 }
    }
  } }));
  await page.goto('/');
  const titles = page.locator('.home-post h3');
  await expect(titles).toHaveText(['고정두 번째 글', '첫 글', '마지막 글', '세 번째 글']);
  await expect(page.locator('#recommended h3')).toHaveText(['첫 글', '세 번째 글', '두 번째 글']);
  await expect(page.locator('#spotlight h3')).toHaveText(['마지막 글', '세 번째 글', '두 번째 글']);
  await page.goto('/?category=' + encodeURIComponent('개발'));
  await expect(titles).toHaveText(['세 번째 글', '첫 글', '두 번째 글']);
});
