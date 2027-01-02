import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import type { ModeratedComment } from '../../src/types/comment';

const fixtureComment = (id: string, hidden = false): ModeratedComment => ({
  id, postId: `post-${id}`, author: `작성자 ${id}`, content: `댓글 본문 ${id}`,
  createdAt: '2026-09-22T01:00:00.000Z',
  moderation: { hidden, version: '2026-09-22T01:00:00.000Z' },
  post: { id: `post-${id}`, title: `원문 제목 ${id}`, slug: 'test-' + id, status: 'published', publicVisible: true }
});

const deferred = () => {
  let resolve = () => {};
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
};

async function mockAdmin(page: Page, handler: (route: Route) => Promise<void>) {
  await page.route('https://fonts.googleapis.com/**', route => route.fulfill({ contentType: 'text/css', body: '' }));
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/comments/moderation')) return handler(route);
    if (path === '/api/auth/config') return route.fulfill({ json: { mode: 'password' } });
    if (path === '/api/auth/me') return route.fulfill({ json: { user: { role: 'admin' } } });
    if (path === '/api/posts') return route.fulfill({ json: { posts: [], total: 0 } });
    if (path === '/api/categories') return route.fulfill({ json: { categories: [], total: 0 } });
    return route.fulfill({ status: 404, json: { message: `Unmocked API: ${path}` } });
  });
  await page.goto('/admin?section=comments', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: '댓글 관리', exact: true })).toBeVisible();
}

async function listResponse(route: Route, items: ModeratedComment[]) {
  const params = new URL(route.request().url()).searchParams;
  const page = Number(params.get('page') ?? 1);
  const pageSize = Number(params.get('pageSize') ?? 20);
  const visibility = params.get('visibility') ?? 'all';
  const counts = { all: items.length, public: 0, private: 0, hidden: 0, trashed: 0 };
  const filtered = items.filter(comment => {
    const state = comment.moderation.hidden ? 'hidden' : comment.post.status === 'trashed' ? 'trashed'
      : comment.post.publicVisible ? 'public' : 'private';
    counts[state]++;
    return visibility === 'all' || visibility === state;
  });
  await route.fulfill({ json: {
    counts, posts: items.map(item => item.post),
    comments: filtered.slice((page - 1) * pageSize, page * pageSize), total: filtered.length,
    page, pageSize, hasMore: page * pageSize < filtered.length
  } });
}

async function callTwiceInSameTurn(button: Locator) {
  await button.evaluate(element => {
    // Exercise the mutation guard separately from React's disabled button state.
    const key = Object.keys(element).find(item => item.startsWith('__reactProps$'));
    if (!key) throw new Error('React action-button props not found');
    const action = (element as unknown as Record<string, { onClick: () => void }>)[key].onClick;
    action();
    action();
  });
}

test('moderation list retries errors, filters and paginates with plaintext content on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const items = Array.from({ length: 21 }, (_, index) => fixtureComment(String(index + 1), index === 20));
  items[0].content = '<img src=x onerror="window.__moderationXss = true">\n<script>alert("x")</script>';
  items[1].post = { ...items[1].post, status: 'draft', publicVisible: false };
  items[2].post = { ...items[2].post, status: 'trashed', publicVisible: false };
  const pending = deferred();
  let failReads = true;
  const reads: string[] = [];
  await mockAdmin(page, async route => {
    expect(route.request().method()).toBe('GET');
    reads.push(new URL(route.request().url()).search);
    await pending.promise;
    if (failReads) return route.fulfill({ status: 500, json: { message: '댓글 목록 읽기 오류' } });
    return listResponse(route, items);
  });
  await expect(page.getByRole('status')).toHaveText('댓글 목록을 불러오는 중입니다.');
  pending.resolve();
  await expect(page.getByRole('alert')).toContainText('댓글 목록 읽기 오류');
  failReads = false;
  await page.getByRole('button', { name: '댓글 목록 다시 시도', exact: true }).click();
  await expect(page.getByText('총 21개', { exact: true })).toBeVisible();
  const first = page.getByTestId('moderation-comment-1');
  await expect(first.getByText(items[0].content, { exact: true })).toBeVisible();
  await expect(first.locator('img, script')).toHaveCount(0);
  expect(await page.evaluate(() => '__moderationXss' in window)).toBe(false);
  await expect(page.getByTestId('moderation-comment-2')).toContainText('원문 비공개');
  await expect(page.getByTestId('moderation-comment-2').getByRole('link')).toHaveCount(0);
  await expect(page.getByTestId('moderation-comment-3')).toContainText('휴지통');
  await expect(first.getByRole('link', { name: '댓글 보기' })).toHaveAttribute('href', '/posts/test-1#comment-1');
  await page.getByRole('button', { name: '다음 댓글', exact: true }).click();
  await expect(page.getByText('2 / 2 페이지', { exact: true })).toBeVisible();
  await expect(page.getByTestId('moderation-comment-21')).toBeVisible();
  await expect(page.getByRole('button', { name: '다음 댓글', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '숨김 1', exact: true }).click();
  await expect(page.getByText('총 1개', { exact: true })).toBeVisible();
  await expect(page.getByText('1 / 1 페이지', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '숨김 해제', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: '댓글 보기' })).toHaveCount(0);
  await page.getByRole('button', { name: '공개 18', exact: true }).click();
  await expect(page.getByText('총 18개', { exact: true })).toBeVisible();
  await expect(page.getByTestId('moderation-comment-21')).toHaveCount(0);
  expect(reads.some(query => query.includes('page=2'))).toBe(true);
  expect(reads.some(query => query.includes('visibility=hidden'))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test('hide and unhide are versioned single-flight operations without a commenter password', async ({ page }) => {
  let comment = fixtureComment('toggle');
  const pending = deferred();
  const writes: Array<Record<string, unknown>> = [];
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, [comment]);
    expect(route.request().method()).toBe('PATCH');
    const body = route.request().postDataJSON() as Record<string, unknown>;
    expect(body.expectedVersion).toBe(comment.moderation.version);
    expect(body).not.toHaveProperty('password');
    writes.push(body);
    await pending.promise;
    comment = { ...comment, moderation: {
      hidden: Boolean(body.hidden), version: `2026-09-22T01:0${writes.length}:00.000Z`
    } };
    return route.fulfill({ json: { comment } });
  });
  const row = page.getByTestId('moderation-comment-toggle');
  await expect(row).toBeVisible();
  await callTwiceInSameTurn(row.getByRole('button', { name: '댓글 숨기기', exact: true }));
  await expect.poll(() => writes.length).toBe(1);
  await expect(row.getByRole('button', { name: '처리 중...', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: '전체 1', exact: true })).toBeDisabled();
  pending.resolve();
  await expect(row.getByRole('button', { name: '숨김 해제', exact: true })).toBeEnabled();
  await expect(page.getByRole('status')).toContainText('댓글을 숨겼습니다.');
  expect(writes).toEqual([{ hidden: true, expectedVersion: '2026-09-22T01:00:00.000Z' }]);
  await row.getByRole('button', { name: '숨김 해제', exact: true }).click();
  await expect(row.getByRole('button', { name: '댓글 숨기기', exact: true })).toBeEnabled();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual({ hidden: false, expectedVersion: '2026-09-22T01:01:00.000Z' });
});

test('permanent deletion requires confirmation, supports keyboard cancellation and preserves other comments', async ({ page }) => {
  let items = [fixtureComment('delete'), fixtureComment('keep')];
  const pending = deferred();
  let deletes = 0;
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, items);
    expect(route.request().method()).toBe('DELETE');
    expect(route.request().postDataJSON()).toEqual({ expectedVersion: items[0].moderation.version });
    deletes += 1;
    await pending.promise;
    items = items.filter(comment => comment.id !== 'delete');
    return route.fulfill({ status: 204 });
  });
  const row = page.getByTestId('moderation-comment-delete');
  const trigger = row.getByRole('button', { name: '댓글 영구삭제', exact: true });
  await trigger.click();
  const confirmation = row.getByRole('group', { name: '댓글 영구삭제 확인', exact: true });
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByRole('button', { name: '삭제 취소', exact: true })).toBeFocused();
  expect(deletes).toBe(0);
  await page.keyboard.press('Escape');
  await expect(confirmation).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  expect(deletes).toBe(0);
  await callTwiceInSameTurn(confirmation.getByRole('button', { name: '댓글 영구삭제 확인', exact: true }));
  await expect.poll(() => deletes).toBe(1);
  await expect(confirmation.getByRole('button', { name: '삭제 중...', exact: true })).toBeDisabled();
  pending.resolve();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId('moderation-comment-keep')).toContainText('댓글 본문 keep');
  await expect(page.getByRole('status')).toHaveText('댓글을 영구삭제했습니다.');
  await expect(page.getByTestId('moderation-comment-keep').getByRole('button', { name: '댓글 숨기기' })).toBeFocused();
  expect(deletes).toBe(1);
});

test('conflicting moderation refreshes the latest version and never automatically repeats a write', async ({ page }) => {
  let comment = fixtureComment('conflict');
  const writes: Array<Record<string, unknown>> = [];
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, [comment]);
    const body = route.request().postDataJSON() as Record<string, unknown>;
    writes.push(body);
    if (writes.length === 1) {
      comment = { ...comment, moderation: { hidden: true, version: '2026-09-22T02:00:00.000Z' } };
      return route.fulfill({ status: 409, json: { message: '다른 관리자가 댓글 상태를 변경했습니다.' } });
    }
    expect(body.expectedVersion).toBe('2026-09-22T02:00:00.000Z');
    comment = { ...comment, moderation: { hidden: false, version: '2026-09-22T03:00:00.000Z' } };
    return route.fulfill({ json: { comment } });
  });
  const row = page.getByTestId('moderation-comment-conflict');
  await row.getByRole('button', { name: '댓글 숨기기', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('다른 관리자가 댓글 상태를 변경했습니다.');
  await expect(row.getByRole('button', { name: '숨김 해제', exact: true })).toBeEnabled();
  expect(writes).toHaveLength(1);
  await row.getByRole('button', { name: '숨김 해제', exact: true }).click();
  await expect(row.getByRole('button', { name: '댓글 숨기기', exact: true })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(writes).toHaveLength(2);
});

test('an uncertain write blocks further actions until a fresh moderation list is available', async ({ page }) => {
  const comment = fixtureComment('uncertain');
  let failReads = false;
  let writes = 0;
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') {
      if (failReads) return route.fulfill({ status: 500, json: { message: '목록 재확인 실패' } });
      return listResponse(route, [comment]);
    }
    writes += 1;
    failReads = true;
    return route.fulfill({ status: 500, json: { message: '댓글 변경 응답 실패' } });
  });
  const row = page.getByTestId('moderation-comment-uncertain');
  await row.getByRole('button', { name: '댓글 숨기기', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('목록을 다시 불러온 뒤 진행해 주세요.');
  await expect(row.getByRole('button', { name: '댓글 숨기기', exact: true })).toBeDisabled();
  await expect(row.getByRole('button', { name: '댓글 영구삭제', exact: true })).toBeDisabled();
  expect(writes).toBe(1);
  failReads = false;
  await page.getByRole('button', { name: '댓글 목록 다시 시도', exact: true }).click();
  await expect(row.getByRole('button', { name: '댓글 숨기기', exact: true })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(writes).toBe(1);
});

test('a failed status change never labels old comments with a new status', async ({ page }) => {
  const items = [fixtureComment('shown'), fixtureComment('hidden', true)];
  let fail = true;
  await mockAdmin(page, async route => {
    if (fail && route.request().url().includes('visibility=hidden')) {
      return route.fulfill({ status: 500, json: { message: '필터 조회 실패' } });
    }
    return listResponse(route, items);
  });
  await page.getByRole('button', { name: '숨김 1', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('필터 조회 실패');
  await expect(page.getByTestId('moderation-comment-shown')).toHaveCount(0);
  await expect(page.getByText('총 2개')).toHaveCount(0);
  fail = false;
  await page.getByRole('button', { name: '댓글 목록 다시 시도' }).click();
  await expect(page.getByTestId('moderation-comment-hidden')).toBeVisible();
  await expect(page.getByTestId('moderation-comment-shown')).toHaveCount(0);
});

test('keeps a moderated row in place, falls forward after hiding and starts a new page at the top', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 770 });
  const items = Array.from({ length: 46 }, (_, index) => fixtureComment(String(index + 1)));
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, items);
    const target = items.find(item => route.request().url().endsWith('/' + item.id))!;
    target.moderation.hidden = true;
    return route.fulfill({ json: { comment: target } });
  });
  const row = (id: number) => page.getByTestId('moderation-comment-' + id);
  const center = async (id: number) => {
    await row(id).evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    return row(id).evaluate(el => el.getBoundingClientRect().top);
  };
  const top = await center(14);
  await row(14).getByRole('button', { name: '댓글 숨기기' }).click();
  await expect(row(14).getByRole('button', { name: '숨김 해제' })).toBeFocused();
  expect(Math.abs((await row(14).boundingBox())!.y - top)).toBeLessThan(3);
  await page.getByRole('button', { name: '공개 45', exact: true }).click();
  await expect(row(14)).toHaveCount(0);
  const previous = await center(12);
  await row(12).getByRole('button', { name: '댓글 숨기기' }).click();
  await expect(row(13).getByRole('button', { name: '댓글 숨기기' })).toBeFocused();
  expect(Math.abs((await row(13).boundingBox())!.y - previous)).toBeLessThan(3);
  await page.getByRole('button', { name: '다음 댓글' }).click();
  await expect(row(23)).toBeFocused();
  await expect(row(23)).toBeInViewport({ ratio: 0.95 });
  await expect(page).toHaveURL(/cmPage=2/);
  await page.reload();
  await expect(page.getByText('2 / 3 페이지')).toBeVisible();
  await expect(page.getByRole('button', { name: '공개 44', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('searchbox').fill('댓글');
  await expect(page.getByText('1 / 3 페이지')).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeFocused();
});

test('retains a combined query across refreshes and expands mobile three-line previews', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const item = fixtureComment('long');
  item.content = '한 단락의 긴 댓글입니다. 다른 화면에서도 내용이 잘 보이나요? '.repeat(22);
  const reads: URLSearchParams[] = [];
  await mockAdmin(page, async route => {
    reads.push(new URL(route.request().url()).searchParams);
    return listResponse(route, [item]);
  });
  const text = page.getByText(item.content, { exact: true });
  await expect(page.getByRole('button', { name: '펼쳐보기' })).toBeVisible();
  const preview = (await text.boundingBox())!.height;
  expect(preview).toBeLessThan(80);
  await page.getByRole('button', { name: '펼쳐보기' }).click();
  await expect.poll(async () => (await text.boundingBox())!.height).toBeGreaterThan(preview);
  await page.getByRole('button', { name: '접기', exact: true }).click();
  await page.getByRole('button', { name: '필터', exact: true }).click();
  await page.getByLabel('게시글 선택').selectOption('post-long');
  await page.getByLabel('댓글 정렬').selectOption('oldest');
  await page.getByLabel('페이지당 댓글 수').selectOption('50');
  await page.getByLabel('시작일').fill('2026-09-01');
  await page.getByLabel('종료일').fill('2026-09-30');
  await page.getByRole('searchbox').fill('긴 댓글');
  await expect.poll(() => reads.at(-1)?.get('q')).toBe('긴 댓글');
  const query = { q: '긴 댓글', postId: 'post-long', sort: 'oldest', pageSize: '50', from: '2026-09-01', to: '2026-09-30' };
  expect(Object.fromEntries(reads.at(-1)!)).toMatchObject(query);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.reload();
  await expect(page.getByRole('searchbox')).toHaveValue('긴 댓글');
  await expect(page.getByText('총 1개')).toBeVisible();
  expect(Object.fromEntries(reads.at(-1)!)).toMatchObject(query);
  await page.getByRole('button', { name: '필터 초기화' }).click();
  await expect(page).toHaveURL(/admin\?section=comments$/);
});
