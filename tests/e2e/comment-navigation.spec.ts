import { expect, test } from '@playwright/test';

const post = {
  id: 'comment-origin', slug: 'comment-navigation', title: '댓글 위치 확인', tags: [], category: '테스트',
  publishedAt: '2026-01-01', summary: '댓글 링크 테스트', status: 'published',
  contentHtml: '<h2>첫 번째 절</h2>' + '<p>댓글이 본문 아래에서 로드됩니다.</p>'.repeat(40)
};
const comments = ['첫 댓글', '찾으려는 댓글'].map((content, i) => ({
  id: 'item-' + i, postId: post.id, author: '독자 ' + i, content, createdAt: '2026-01-02T04:10:00Z'
}));

test('dashboard opens the chosen comment or the complete list without stale filters', async ({ page }) => {
  const login = await page.request.post('/api/auth/login', {
    data: { password: process.env.ADMIN_PASSWORD ?? 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  const reads: URLSearchParams[] = [];
  await page.route('**/api/comments/moderation?**', route => {
    const query = new URL(route.request().url()).searchParams;
    reads.push(query);
    return route.fulfill({ json: {
      comments: comments.map(item => ({
        ...item, post: { ...post, publicVisible: true }, moderation: { hidden: false, version: item.createdAt }
      })),
      counts: { all: 2, public: 2, hidden: 0, private: 0, trashed: 0 },
      posts: [{ id: post.id, title: post.title }], page: 1, pageSize: Number(query.get('pageSize')), total: 2, hasMore: false
    } });
  });
  await page.goto('/admin?section=dashboard&status=draft&page=4');
  await page.getByRole('button', { name: /찾으려는 댓글/ }).click();
  expect(reads[0].get('pageSize')).toBe('3');
  await expect(page).toHaveURL(/\/admin\?section=comments&commentId=item-1$/);
  await expect.poll(() => reads.some(params => params.get('focusId') === 'item-1')).toBe(true);
  const target = page.getByTestId('moderation-comment-item-1');
  await expect(target).toBeFocused();
  await expect(target).toHaveAttribute('data-highlight', 'true');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: '댓글 관리 관리 메뉴 열기' }).click();
  await page.getByRole('navigation', { name: '관리 메뉴' }).getByRole('button', { name: '대시보드' }).click();
  await expect(page).toHaveURL(/\/admin\?section=dashboard$/);
  await page.getByRole('button', { name: '댓글 전체', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\?section=comments$/);
});

test('Access renewal retains the comment target and list filters', async ({ page }) => {
  await page.route('**/api/auth/config', route => route.fulfill({ json: { mode: 'cloudflare-access' } }));
  await page.route('**/admin/api/auth/me', route => route.fulfill({ status: 401, json: { message: '인증 만료' } }));
  const query = new URLSearchParams({
    section: 'comments', commentId: 'item-1', cmQ: '찾을 댓글', cmPost: post.id, cmFrom: '2026-01-01',
    cmTo: '2026-01-03', cmSort: 'oldest', cmStatus: 'public', cmPage: '2', cmSize: '50'
  });
  await page.goto('/admin?' + query + '&unrelated=discard', { waitUntil: 'commit' });
  await expect(page.getByRole('button', { name: 'Cloudflare Access로 다시 인증' })).toBeVisible();
  await expect(page).toHaveURL(url => url.pathname === '/admin' && url.searchParams.toString() === query.toString());
});

test('direct comment links wait for the list and coexist with heading history', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 750 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/posts?summary=true', route => route.fulfill({ json: { posts: [post], total: 1 } }));
  await page.route('**/api/posts/' + post.slug, route => route.fulfill({ json: post }));
  await page.route('**/api/posts/' + post.slug + '/view', route => route.fulfill({ json: { slug: post.slug, views: 1 } }));
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/comments?**', async route => {
    await gate;
    await route.fulfill({ json: { comments } });
  });
  const target = page.locator('#comment-item-1');
  try {
    await page.goto('/posts/' + post.slug + '#comment-item-1', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.post-content h2')).toBeVisible();
    await expect(target).toHaveCount(0);
  } finally {
    release();
  }
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  await expect(target).toHaveClass(/ring-4/);
  await expect(target).not.toHaveClass(/ring-4/);
  await page.evaluate(() => { window.location.hash = document.querySelector('.post-content h2')!.id; });
  await expect(page.locator('.post-content h2')).toBeFocused();
  await page.goBack();
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
});
