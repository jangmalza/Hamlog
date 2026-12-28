import { expect, test } from '@playwright/test';

const backendOrigin = `http://127.0.0.1:${process.env.E2E_API_PORT ?? process.env.PORT ?? '4100'}`;

test('홈 글 목록은 조회수를 발행일 옆에 표시하고 보기 방식을 전환한다', async ({ page, request }) => {
  const uniqueId = Date.now();
  const title = `조회수 카드 테스트 ${uniqueId}`;
  const slug = `post-card-views-${uniqueId}`;
  let postId = '';

  const loginResponse = await request.post(`${backendOrigin}/api/auth/login`, {
    data: { password: process.env.ADMIN_PASSWORD ?? 'e2e-password' }
  });
  expect(loginResponse.status()).toBe(200);
  const authCookie = loginResponse.headers()['set-cookie']?.split(';', 1)[0] ?? '';
  expect(authCookie).not.toBe('');

  try {
    const createResponse = await request.post(`${backendOrigin}/api/posts`, {
      headers: { Cookie: authCookie, Origin: backendOrigin },
      data: {
        slug,
        title,
        summary: '게시글 발행일과 조회수 표시를 검증합니다.',
        category: '테스트',
        contentJson: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '조회수 테스트 본문' }] }]
        },
        publishedAt: new Date().toISOString(),
        tags: ['조회수', '카드'],
        status: 'published',
        sections: []
      }
    });
    expect(createResponse.status()).toBe(201);
    const created = await createResponse.json() as { id: string };
    postId = created.id;

    for (let index = 0; index < 2; index += 1) {
      // View counting only accepts the site's own origin, like a reader's browser sends.
      const viewResponse = await request.post(`${backendOrigin}/api/posts/${slug}/view`, {
        headers: { Origin: backendOrigin }
      });
      expect(viewResponse.status()).toBe(200);
    }

    await page.goto('/');
    const compactCard = page.locator('#writing').locator(`a[href="/posts/${slug}"]`);
    const viewCount = compactCard.getByTestId('post-view-count');
    await expect(compactCard).toBeVisible();
    await expect(viewCount).toHaveText('조회 2회');
    await expect(viewCount).toHaveAttribute('aria-label', '조회 2회');

    const desktopPosition = await compactCard.evaluate(card => {
      const counter = card.querySelector<HTMLElement>('[data-testid="post-view-count"]');
      if (!counter) throw new Error('조회수 표시를 찾을 수 없습니다.');
      const date = card.querySelector('time')!.getBoundingClientRect();
      const views = counter.getBoundingClientRect();
      return {
        gap: views.left - date.right,
        offset: Math.abs((views.top + views.bottom) / 2 - (date.top + date.bottom) / 2)
      };
    });
    expect(desktopPosition.gap).toBeGreaterThan(0);
    expect(desktopPosition.gap).toBeLessThan(24);
    expect(desktopPosition.offset).toBeLessThan(2);
    const summary = compactCard.getByText('게시글 발행일과 조회수 표시를 검증합니다.');
    await expect(summary).toBeVisible();
    await page.getByRole('button', { name: '목록형' }).click();
    await expect(summary).toBeHidden();
    await expect(viewCount).toBeVisible();
    await page.getByRole('button', { name: '요약형' }).click();
    await expect(summary).toBeVisible();
    await expect(page.locator('.home-page svg')).toHaveCount(0);
    await expect(compactCard.locator('h3')).toHaveCSS('font-family', /^SUIT/);

    await page.setViewportSize({ width: 320, height: 720 });
    await expect(viewCount).toBeVisible();
    const pageWidth = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth
    }));
    expect(pageWidth.scrollWidth).toBeLessThanOrEqual(pageWidth.clientWidth);
  } finally {
    if (postId) {
      const deleteResponse = await request.delete(`${backendOrigin}/api/posts/${postId}`, {
        headers: { Cookie: authCookie, Origin: backendOrigin }
      });
      expect(deleteResponse.status()).toBe(204);
    }
  }
});

test('홈에서 인기글, 프로필, 하위 카테고리와 모바일 필터를 함께 사용할 수 있다', async ({ page }) => {
  const posts = [12, 38, 21, 10].map((views, index) => ({
    id: String(index), slug: `example-${index}`, featured: index === 3, title: `테스트 글 ${index}`, views,
    category: index ? '홈 서버' : '개발', tags: [], summary: '요약',
    status: 'published', publishedAt: '2026-01-01'
  }));
  await page.route(url => url.pathname === '/api/posts', route => route.fulfill({ json: { posts, total: 4 } }));
  await page.route('**/api/categories', route => route.fulfill({ json: { categories: [
    { id: 'a', name: '인프라', parentId: null, order: 0 },
    { id: 'b', name: '홈 서버', parentId: 'a', order: 0 }
  ] } }));
  await page.route('**/api/profile', route => route.fulfill({
    json: { profile: { name: '현우', tagline: '기술 기록', description: '프로필 소개입니다.' } }
  }));
  await page.goto('/');
  const ranked = page.getByRole('region', { name: '인기글' });
  const results = page.locator('#post-search-results');
  await expect(ranked.getByRole('heading', { level: 3 })).toHaveText(['테스트 글 1', '테스트 글 2', '테스트 글 0']);
  await expect(page.getByRole('region', { name: '추천글' }).getByRole('heading', { level: 3 })).toHaveText('테스트 글 3');
  await expect(ranked.getByRole('link').first()).toHaveCSS('border-top-width', '1px');
  await page.getByRole('button', { name: '현우', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('프로필 소개입니다.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();

  await page.getByRole('button', { name: '인프라 하위 카테고리' }).click();
  await page.getByRole('button', { name: /홈 서버/ }).click();
  await expect(results.getByRole('link')).toHaveCount(3);
  await expect(ranked).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  const select = page.getByRole('combobox', { name: '카테고리 선택' });
  await expect(select).toHaveValue('홈 서버');
  await page.route('**/api/search?**', route => route.fulfill({ json: { posts, total: 4, hasMore: false } }));
  const search = page.getByRole('searchbox');
  await search.fill('테스트');
  await expect(search).toHaveValue('테스트');
  await page.getByRole('button', { name: '검색 초기화' }).click();
  await select.selectOption('');
  await expect(search).toHaveValue('');
  await expect(ranked).toBeVisible();
  await expect(results.getByRole('link')).toHaveCount(4);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
