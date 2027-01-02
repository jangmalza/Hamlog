import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import type { ModeratedComment } from '../../src/types/comment';

const fixtureComment = (id: string, hidden = false): ModeratedComment => ({
  id, postId: `post-${id}`, author: `작성자 ${id}`, content: `댓글 본문 ${id}`,
  createdAt: '2026-09-22T01:00:00.000Z',
  moderation: { hidden, version: '2026-09-22T01:00:00.000Z' },
  post: { id: `post-${id}`, title: `원문 제목 ${id}`, slug: 'test-' + id, status: 'published', publicVisible: true }
});

const removedComment = (id: string) => {
  const comment = fixtureComment(id);
  const deletedAt = '2026-10-02T13:00:00.000Z';
  comment.moderation = { hidden: false, version: deletedAt, deletedAt };
  return comment;
};

const commentRow = (page: Page, id: string) => page.getByTestId('moderation-comment-' + id);
const pageSelection = (page: Page) => page.getByRole('checkbox', { name: '현재 페이지 전체 선택', exact: true });
const selectedAction = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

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
  const counts = { all: 0, public: 0, private: 0, hidden: 0, trashed: 0, deleted: 0 };
  const filtered = items.filter(comment => {
    if (comment.moderation.deletedAt) {
      counts.deleted++;
      return visibility === 'deleted';
    }
    counts.all++;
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
  let items = [removedComment('delete'), removedComment('keep'), fixtureComment('active')];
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
  await expect(commentRow(page, 'active')).toBeVisible();
  await expect(page.getByRole('button', { name: '댓글 영구삭제' })).toHaveCount(0);
  await selectedAction(page, '댓글 휴지통').click();
  const row = page.getByTestId('moderation-comment-delete');
  const trigger = row.getByRole('button', { name: '댓글 영구삭제', exact: true });
  await expect(trigger).toBeVisible();
  await expect(commentRow(page, 'active')).toHaveCount(0);
  await expect(page.getByRole('checkbox')).toHaveCount(0);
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
  await expect(commentRow(page, 'keep').getByRole('button', { name: '복원' })).toBeFocused();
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
  await expect(row.getByRole('button', { name: '휴지통으로 이동', exact: true })).toBeDisabled();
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

test('a hidden comment moves to its own trash and restores with its prior visibility', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const comment = fixtureComment('hidden', true);
  const other = fixtureComment('other');
  other.post = { ...other.post, status: 'trashed', publicVisible: false };
  const actions: string[] = [];
  await mockAdmin(page, async route => {
    const req = route.request();
    if (req.method() === 'GET') return listResponse(route, [comment, other]);
    expect(req.method()).toBe('PATCH');
    const action = actions.length === 0 ? 'trash' : 'restore';
    expect(req.postDataJSON()).toEqual({ action, expectedVersion: comment.moderation.version });
    actions.push(action);
    const version = '2026-10-02T13:0' + actions.length + ':00.000Z';
    comment.moderation = { hidden: true, version, deletedAt: action === 'trash' ? version : undefined };
    return route.fulfill({ json: { comment } });
  });
  const row = commentRow(page, 'hidden');
  await row.getByRole('button', { name: '휴지통으로 이동' }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByText('총 1개', { exact: true })).toBeVisible();
  await expect(commentRow(page, 'other')).toBeVisible();
  await selectedAction(page, '댓글 휴지통').click();
  await expect(row).toContainText('삭제 일시');
  await page.reload();
  await expect(row).toContainText('삭제 일시');
  await expect(commentRow(page, 'other')).toHaveCount(0);
  await expect(row.getByRole('link', { name: '댓글 보기' })).toHaveCount(0);
  await expect(row.getByRole('button', { name: '숨김 해제' })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await row.getByRole('button', { name: '복원', exact: true }).click();
  await expect(row).toHaveCount(0);
  await selectedAction(page, '댓글 목록으로').click();
  await expect(row.getByRole('button', { name: '숨김 해제' })).toBeEnabled();
  await expect(row.getByRole('link', { name: '댓글 보기' })).toHaveCount(0);
  expect(actions).toEqual(['trash', 'restore']);
});

test('hide undo works after the row leaves the public tab and uses the returned version', async ({ page }) => {
  const comment = fixtureComment('undo');
  const writes: unknown[] = [];
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, [comment]);
    expect(route.request().method()).toBe('PATCH');
    writes.push(route.request().postDataJSON());
    comment.moderation = { hidden: writes.length === 1, version: 'changed-' + writes.length };
    return route.fulfill({ json: { comment } });
  });
  await selectedAction(page, '공개 1').click();
  const row = commentRow(page, 'undo');
  await row.getByRole('button', { name: '댓글 숨기기' }).click();
  await expect(row).toHaveCount(0);
  await selectedAction(page, '실행 취소').click();
  await expect(row.getByRole('button', { name: '댓글 숨기기' })).toBeEnabled();
  expect(writes).toEqual([
    { hidden: true, expectedVersion: comment.createdAt },
    { hidden: false, expectedVersion: 'changed-1' }
  ]);
});

test('page selection clears on navigation, and only selected comments are unhidden', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 });
  const items = Array.from({ length: 21 }, (_, index) => fixtureComment(String(index + 1), true));
  const writes: unknown[] = [];
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, items);
    expect(route.request().method()).toBe('POST');
    expect(new URL(route.request().url()).pathname).toBe('/api/comments/moderation/bulk');
    writes.push(route.request().postDataJSON());
    const results = items.slice(0, 2).map(item => {
      item.moderation = { hidden: false, version: 'new-' + item.id };
      return { id: item.id, status: 'changed', version: item.moderation.version };
    });
    return route.fulfill({ json: { results } });
  });
  const all = pageSelection(page);
  await all.check();
  await expect(page.locator('li input[type="checkbox"]:checked')).toHaveCount(20);
  await expect(selectedAction(page, '선택 숨기기')).toBeDisabled();
  await selectedAction(page, '다음 댓글').click();
  await expect(commentRow(page, '21')).toBeVisible();
  await expect(all).not.toBeChecked();
  await all.check();
  await selectedAction(page, '숨김 21').click();
  await expect(commentRow(page, '1')).toBeVisible();
  await expect(all).not.toBeChecked();
  await all.check();
  await selectedAction(page, '선택 해제').click();
  await expect(page.locator('input[type="checkbox"]:checked')).toHaveCount(0);
  await commentRow(page, '1').getByRole('checkbox').check();
  await commentRow(page, '2').getByRole('checkbox').check();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await selectedAction(page, '선택 숨김 해제').click();
  await expect(page.getByText('총 19개', { exact: true })).toBeVisible();
  await expect(commentRow(page, '1')).toHaveCount(0);
  await expect(commentRow(page, '2')).toHaveCount(0);
  await expect(commentRow(page, '3')).toBeVisible();
  expect(writes).toEqual([{ hidden: false, items: [
    { id: '1', expectedVersion: items[0].createdAt }, { id: '2', expectedVersion: items[1].createdAt }
  ] }]);
});

test('mixed bulk result lists failures, guards duplicate clicks and undoes only successful changes', async ({ page }) => {
  const changed = fixtureComment('changed');
  const unchanged = fixtureComment('unchanged', true);
  const failed = fixtureComment('failed');
  const items = [changed, unchanged, failed];
  const original = items.map(item => ({ id: item.id, expectedVersion: item.moderation.version }));
  const pending = deferred();
  const writes: unknown[] = [];
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') return listResponse(route, items);
    expect(route.request().method()).toBe('POST');
    expect(new URL(route.request().url()).pathname).toBe('/api/comments/moderation/bulk');
    writes.push(route.request().postDataJSON());
    await pending.promise;
    const hiding = writes.length === 1;
    changed.moderation = { hidden: hiding, version: hiding ? 'after-hide' : 'after-undo' };
    const saved = { id: changed.id, status: 'changed', version: changed.moderation.version };
    const results = hiding ? [
      saved,
      { id: unchanged.id, status: 'unchanged', version: unchanged.moderation.version },
      { id: failed.id, status: 'failed', message: '다른 탭에서 수정한 댓글입니다.' }
    ] : [saved];
    return route.fulfill({ json: { results } });
  });
  await pageSelection(page).check();
  await callTwiceInSameTurn(selectedAction(page, '선택 숨기기'));
  await expect.poll(() => writes.length).toBe(1);
  await expect(pageSelection(page)).toBeDisabled();
  pending.resolve();
  await expect(page.getByText(/다른 탭에서 수정한 댓글입니다/).first()).toBeVisible();
  await expect(commentRow(page, changed.id).getByRole('button', { name: '숨김 해제' })).toBeEnabled();
  await selectedAction(page, '실행 취소').click();
  await expect(commentRow(page, changed.id).getByRole('button', { name: '댓글 숨기기' })).toBeEnabled();
  await expect(commentRow(page, unchanged.id).getByRole('button', { name: '숨김 해제' })).toBeEnabled();
  expect(writes).toEqual([
    { hidden: true, items: original },
    { hidden: false, items: [{ id: changed.id, expectedVersion: 'after-hide' }] }
  ]);
});

test('lost bulk response requires a fresh read without replaying the write or offering undo', async ({ page }) => {
  const items = [fixtureComment('first'), fixtureComment('second')];
  let failReads = false;
  let writes = 0;
  await mockAdmin(page, async route => {
    if (route.request().method() === 'GET') {
      if (failReads) return route.fulfill({ status: 500, json: { message: '재조회 실패' } });
      return listResponse(route, items);
    }
    writes++;
    failReads = true;
    items[0].moderation = { hidden: true, version: 'saved-before-timeout' };
    return route.fulfill({ status: 504, json: { message: '처리 결과를 확인할 수 없습니다.' } });
  });
  await pageSelection(page).check();
  await selectedAction(page, '선택 숨기기').click();
  await expect(selectedAction(page, '댓글 목록 다시 시도')).toBeEnabled();
  await expect(pageSelection(page)).toBeDisabled();
  await expect(selectedAction(page, '실행 취소')).toHaveCount(0);
  failReads = false;
  await selectedAction(page, '댓글 목록 다시 시도').click();
  await expect(commentRow(page, 'first').getByRole('button', { name: '숨김 해제' })).toBeEnabled();
  await expect(commentRow(page, 'second').getByRole('button', { name: '댓글 숨기기' })).toBeEnabled();
  expect(writes).toBe(1);
});
