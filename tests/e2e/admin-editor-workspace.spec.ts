import { expect, test, type Page } from '@playwright/test';

interface WorkspacePost {
  id: string;
  title: string;
  contentJson: unknown;
}

async function openWorkspace(page: Page) {
  const login = await page.request.post('/api/auth/login', {
    data: { password: process.env.ADMIN_PASSWORD ?? 'e2e-password' }
  });
  expect(login.ok(), `로그인 실패 (${login.status()}): ${await login.text()}`).toBe(true);
  await page.goto('/admin?section=posts&new=1');
  await expect(page.getByPlaceholder('제목을 입력하세요')).toBeVisible();
  const unique = `${Date.now()}-${test.info().parallelIndex}`;
  const created = await page.evaluate(async unique => {
    const response = await fetch('/api/posts', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: `작업 공간 회귀 ${unique}`,
        slug: `editor-workspace-${unique}`,
        summary: '관리자 작업 공간 회귀 테스트용 초안입니다.',
        category: '테스트',
        status: 'draft',
        publishedAt: '2026-09-08',
        tags: [],
        sections: [],
        contentJson: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: '저장된 원본 본문입니다.' }] }]
        }
      })
    });
    return { status: response.status, body: await response.text() };
  }, unique);
  expect(created.status, `초안 생성 실패 (${created.status}): ${created.body}`).toBe(201);
  const post = JSON.parse(created.body) as WorkspacePost;
  await page.goto(`/admin?section=posts&post=${post.id}`);
  await expect(page.getByPlaceholder('제목을 입력하세요')).toHaveValue(post.title);
  await expect(page.locator('.ProseMirror')).toHaveText('저장된 원본 본문입니다.');
  return post;
}

async function deleteWorkspacePost(page: Page, id: string) {
  const result = await page.evaluate(async id => {
    const response = await fetch(`/api/posts/${id}`, { method: 'DELETE', credentials: 'include' });
    return { status: response.status, body: await response.text() };
  }, id);
  expect(result.status, `초안 정리 실패 (${result.status}): ${result.body}`).toBe(204);
}

// `toolOpen`: one of the side tools (outline, revisions, image cleanup) is open.
async function expectPanels(page: Page, listOpen: boolean, toolOpen: boolean) {
  await expect(page.locator('#admin-post-list-toggle')).toHaveAttribute('aria-expanded', String(listOpen));
  if (listOpen) await expect(page.locator('#admin-post-list-panel')).toBeVisible();
  else await expect(page.locator('#admin-post-list-panel')).toBeHidden();
  if (toolOpen) await expect(page.locator('#post-tools-panel')).toBeVisible();
  else await expect(page.locator('#post-tools-panel')).toHaveCount(0);
}

const postMenu = (page: Page) => page.getByRole('button', { name: '글 메뉴 열기', exact: true });

async function choosePostMenuItem(page: Page, name: string) {
  await postMenu(page).click();
  await page.getByRole('button', { name, exact: true }).click();
}

async function expectFittingWorkspace(page: Page) {
  const layout = await page.evaluate(() => {
    const viewportWidth = window.innerWidth;
    const overflowElements = Array.from(document.querySelectorAll<HTMLElement>('.admin-compact *'))
      .filter(element => {
        const rect = element.getBoundingClientRect();
        if (!rect.width || !rect.height || (rect.right + window.scrollX <= viewportWidth && rect.left + window.scrollX >= 0)) return false;
        // Ignore content that is intentionally clipped inside a horizontal scroller.
        for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
          if (['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(parent).overflowX)) return false;
        }
        return true;
      })
      .map(element => {
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          tag: element.tagName.toLowerCase(),
          id: element.id,
          className: element.getAttribute('class')?.slice(0, 160),
          label: element.getAttribute('aria-label') || element.getAttribute('placeholder'),
          left: rect.left + window.scrollX,
          right: rect.right + window.scrollX,
          width: rect.width,
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          minWidth: style.minWidth,
          overflowX: style.overflowX
        };
      }).sort((a, b) => b.right - a.right).slice(0, 20);
    return {
      viewportWidth,
      scrollWidth: document.documentElement.scrollWidth,
      scrollX: window.scrollX,
      listExpanded: document.querySelector('#admin-post-list-toggle')?.getAttribute('aria-expanded'),
      toolOpen: Boolean(document.querySelector('#post-tools-panel')),
      overflowElements
    };
  });
  expect(layout.scrollWidth, `작업 공간 가로 넘침: ${JSON.stringify(layout, null, 2)}`).toBeLessThanOrEqual(layout.viewportWidth);
  await expect.poll(() => page.locator('.admin-compact').evaluate(element => {
    const header = element.querySelector('header')!;
    const expected = Math.ceil(header.getBoundingClientRect().height);
    const actual = parseFloat(getComputedStyle(element).getPropertyValue('--admin-header-offset'));
    return actual === expected;
  })).toBe(true);
}

test('short drafts fill the space above the tags and fixed action bar after resize and focus changes', async ({ page }) => {
  const login = await page.request.post('/api/auth/login', {
    data: { password: process.env.ADMIN_PASSWORD ?? 'e2e-password' }
  });
  expect(login.ok()).toBe(true);
  await page.goto('/admin?section=posts&new=1');
  const editor = page.getByRole('textbox', { name: '글 본문' });
  await expect(editor).toBeVisible();

  const expectFilled = async () => {
    await expect.poll(() => editor.evaluate(element => {
      const bottom = element.getBoundingClientRect().bottom;
      const tags = document.querySelector('input[placeholder="#태그입력"]')!.getBoundingClientRect();
      const bar = document.querySelector('[data-editor-bottom-edge]')!.getBoundingClientRect();
      return bottom <= tags.top && tags.bottom <= bar.top && bar.top - bottom < 70
        && document.documentElement.scrollHeight <= window.innerHeight + 1;
    })).toBe(true);
  };

  await page.setViewportSize({ width: 1033, height: 1257 });
  await expectFilled();
  await editor.click({ position: { x: 25, y: (await editor.boundingBox())!.height - 30 } });
  await expect(editor).toBeFocused();
  await page.keyboard.type('Filling the writing area');
  await choosePostMenuItem(page, '집중 모드 켜기');
  await expectFilled();
  await page.setViewportSize({ width: 390, height: 844 });
  await expectFilled();
  await page.getByRole('button', { name: '집중 모드 끄기' }).click();
  await expectFilled();
  await expect(editor).toHaveText('Filling the writing area');
});

test('desktop side tool and post list open and close without losing edits', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const post = await openWorkspace(page);
  try {
    // The writing screen opens on its own: no list, no side tool.
    await expectPanels(page, false, false);
    const title = page.getByPlaceholder('제목을 입력하세요');
    const editor = page.locator('.ProseMirror');
    const originalEditorBox = (await editor.boundingBox())!;
    const originalWorkspaceWidth = (await page.locator('#admin-post-editor-panel').boundingBox())!.width;
    expect(Math.abs((originalEditorBox.x + originalEditorBox.width / 2) - 800), '글쓰기 영역은 화면 가운데에 온다').toBeLessThan(2);
    await title.fill('접어도 유지되는 작업 중 제목');
    await editor.fill('접어도 유지되는 작업 중 본문');
    await expect(page.getByText('서버 저장 필요', { exact: true })).toBeVisible();

    await choosePostMenuItem(page, '목차');
    await expectPanels(page, false, true);
    const editorBox = (await editor.boundingBox())!;
    const toolBox = (await page.locator('#post-tools-panel').boundingBox())!;
    expect(toolBox.x, '도구 패널은 본문을 가리지 않고 옆에 놓인다').toBeGreaterThanOrEqual(editorBox.x + editorBox.width);
    await page.getByRole('button', { name: '글 목록', exact: true }).click();
    await expectPanels(page, true, true);
    expect((await page.locator('#admin-post-editor-panel').boundingBox())!.width).toBeLessThan(originalWorkspaceWidth - 300);
    await expect(title).toHaveValue('접어도 유지되는 작업 중 제목');
    await expect(editor).toHaveText('접어도 유지되는 작업 중 본문');
    await expectFittingWorkspace(page);
    await page.screenshot({ path: test.info().outputPath('editor-expanded-workspace.png') });

    await page.getByRole('button', { name: '글 목록', exact: true }).click();
    await page.getByRole('button', { name: '목차 닫기', exact: true }).click();
    await expectPanels(page, false, false);
    await expect(title).toHaveValue('접어도 유지되는 작업 중 제목');
    await expect(editor).toHaveText('접어도 유지되는 작업 중 본문');
    const restoredEditorBox = (await editor.boundingBox())!;
    expect(Math.abs(restoredEditorBox.width - originalEditorBox.width)).toBeLessThan(2);
    expect(Math.abs(restoredEditorBox.x - originalEditorBox.x)).toBeLessThan(2);
    await expectFittingWorkspace(page);
    await page.screenshot({ path: test.info().outputPath('editor-focus-workspace.png') });
  } finally {
    await deleteWorkspacePost(page, post.id);
  }
});

test('mobile new-post action protects unsaved edits and opens a blank draft after confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const post = await openWorkspace(page);
  try {
    await expectPanels(page, false, false);
    const newPost = page.getByRole('button', { name: '새 글 작성', exact: true });
    await postMenu(page).click();
    await expect(newPost).toBeEnabled();
    await expect(newPost).toBeInViewport();
    expect((await newPost.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await expect(newPost).toHaveCount(0);

    const title = page.getByPlaceholder('제목을 입력하세요');
    const editor = page.locator('.ProseMirror');
    await title.fill('아직 저장하지 않은 모바일 제목');
    await editor.fill('아직 저장하지 않은 모바일 본문');
    await expect(page.getByText('서버 저장 필요', { exact: true })).toBeVisible();
    let dismissedMessage = '';
    page.once('dialog', async dialog => {
      dismissedMessage = dialog.message();
      await dialog.dismiss();
    });
    await choosePostMenuItem(page, '새 글 작성');
    expect(dismissedMessage).toContain('저장하지 않은 변경사항');
    await expect(page).toHaveURL(new RegExp(`post=${post.id}`));
    await expect(title).toHaveValue('아직 저장하지 않은 모바일 제목');
    await expect(editor).toHaveText('아직 저장하지 않은 모바일 본문');
    await expectFittingWorkspace(page);

    page.once('dialog', dialog => dialog.accept());
    await choosePostMenuItem(page, '새 글 작성');
    await expect(page).not.toHaveURL(/(?:\?|&)post=/);
    await expect(title).toHaveValue('');
    await expect(editor).toHaveText('');
    await expect(page.getByLabel('현재 글 상태: 초안', { exact: true })).toBeVisible();
    await postMenu(page).click();
    await expect(newPost).toBeDisabled();
    await page.keyboard.press('Escape');
    await expectPanels(page, false, false);
    await expectFittingWorkspace(page);

    const savedResponse = await page.evaluate(async () => {
      const response = await fetch('/api/posts?summary=false', { credentials: 'include' });
      return { status: response.status, body: await response.text() };
    });
    expect(savedResponse.status, `원본 초안 조회 실패: ${savedResponse.body}`).toBe(200);
    const saved = JSON.parse(savedResponse.body) as { posts: WorkspacePost[] };
    const unchanged = saved.posts.find(item => item.id === post.id);
    expect(unchanged, `관리자 전체 목록에 원본 초안 ${post.id}이 있어야 합니다.`).toBeDefined();
    expect(unchanged?.title).toBe(post.title);
    expect(unchanged?.contentJson).toEqual(post.contentJson);
    await page.screenshot({ path: test.info().outputPath('editor-mobile-new-draft.png') });
  } finally {
    await deleteWorkspacePost(page, post.id);
  }
});

test('workspace controls reflect actual panels when crossing mobile and desktop breakpoints', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const post = await openWorkspace(page);
  try {
    await expectPanels(page, false, false);
    // The docked list is a wide-screen choice; a phone keeps its own.
    await page.getByRole('button', { name: '글 목록', exact: true }).click();
    await expectPanels(page, true, false);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectPanels(page, false, false);
    await expectFittingWorkspace(page);
    await choosePostMenuItem(page, '목차');
    await expectPanels(page, false, true);

    // An open side tool follows the writer across widths.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await expectPanels(page, false, true);
    await expectFittingWorkspace(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await expectPanels(page, false, true);
    await page.getByRole('button', { name: '글 목록', exact: true }).click();
    await expect(page.locator('#admin-post-list-panel')).toBeVisible();
    await expect(page.locator('#admin-post-editor-panel')).toBeHidden();
    await expect(page.getByRole('button', { name: '편집기로 돌아가기' })).toBeFocused();
    await expectFittingWorkspace(page);

    await page.setViewportSize({ width: 1600, height: 1000 });
    await expectPanels(page, true, true);
    await expect(page.locator('#admin-post-editor-panel')).toBeVisible();
    await expectFittingWorkspace(page);
    await page.setViewportSize({ width: 320, height: 844 });
    await expect(page.locator('#admin-post-editor-panel')).toBeHidden();
    await page.getByRole('button', { name: '편집기로 돌아가기' }).click();
    await expectPanels(page, false, true);
    await expect(page.getByRole('button', { name: '글 목록', exact: true })).toBeFocused();
    await expectFittingWorkspace(page);
    await expect(page.getByPlaceholder('제목을 입력하세요')).toHaveValue(post.title);
    await expect(page.locator('.ProseMirror')).toHaveText('저장된 원본 본문입니다.');

    for (const width of [640, 768, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await expectPanels(page, false, true);
      await expectFittingWorkspace(page);
      const commands = page.getByTestId('post-command-bar');
      expect(await commands.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
      await expect(commands.getByRole('button', { name: '초안 저장', exact: true })).toBeInViewport({ ratio: 1 });
      await expect(commands.getByRole('button', { name: '발행 설정', exact: true })).toBeInViewport({ ratio: 1 });
      await postMenu(page).click();
      await expect(page.getByRole('button', { name: '새 글 작성', exact: true })).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Escape');
    }
  } finally {
    await deleteWorkspacePost(page, post.id);
  }
});

for (const [name, width, height] of [['desktop', 1280, 720], ['mobile', 390, 844]] as const) {
  test(`${name}: the line being typed stays between the tool row and the action bar`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const post = await openWorkspace(page);
    try {
      // Where the caret is, and the strip of the window that the bars leave free.
      const measure = () => page.evaluate(() => {
        const caret = window.getSelection()!.getRangeAt(0).getBoundingClientRect();
        return {
          caretTop: caret.top,
          caretBottom: caret.bottom,
          freeTop: document.querySelector('[data-editor-top-edge]')!.getBoundingClientRect().bottom,
          freeBottom: document.querySelector('[data-editor-bottom-edge]')!.getBoundingClientRect().top
        };
      });
      const editor = page.locator('.ProseMirror');
      await editor.click();
      await page.keyboard.press('Control+End');
      for (let line = 0; line < 45; line += 1) await page.keyboard.press('Enter');
      await page.keyboard.type('맨 아래에서 쓰는 줄');
      await expect.poll(async () => {
        const { caretBottom, freeBottom } = await measure();
        return freeBottom - caretBottom;
      }, { message: '입력 중인 줄이 아래 막대에 가려지지 않는다' }).toBeGreaterThanOrEqual(8);

      await page.keyboard.press('Control+Home');
      await page.keyboard.type('맨 위에서 쓰는 줄');
      await expect.poll(async () => {
        const { caretTop, freeTop } = await measure();
        return caretTop - freeTop;
      }, { message: '입력 중인 줄이 위 도구 줄에 가려지지 않는다' }).toBeGreaterThanOrEqual(8);
      await expectFittingWorkspace(page);
    } finally {
      await deleteWorkspacePost(page, post.id);
    }
  });
}

test('the cover is set by address and cleared in the publish sheet', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const post = await openWorkspace(page);
  try {
    await page.getByRole('button', { name: '발행 설정', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: '발행 설정' });
    const address = sheet.getByLabel('대표 이미지 주소', { exact: true });
    const clear = sheet.getByRole('button', { name: '대표 이미지 지우기', exact: true });
    await expect(sheet.getByText('대표이미지 추가', { exact: true })).toBeVisible();
    await expect(address).toHaveCount(0);
    await expect(clear).toHaveCount(0);

    await sheet.getByRole('button', { name: '주소로 넣기', exact: true }).click();
    await expect(address).toBeFocused();
    await address.fill('/uploads/address-cover.webp');
    await expect(sheet.getByRole('img', { name: '대표 이미지', exact: true })).toHaveAttribute('src', '/uploads/address-cover.webp');
    await expect(page.getByText('서버 저장 필요', { exact: true })).toBeVisible();

    await clear.click();
    await expect(sheet.getByRole('img', { name: '대표 이미지', exact: true })).toHaveCount(0);
    await expect(sheet.getByText('대표이미지 추가', { exact: true })).toBeVisible();
    await expect(address).toHaveCount(0);
    await expect(clear).toHaveCount(0);
    await sheet.getByRole('button', { name: '주소로 넣기', exact: true }).click();
    await address.fill('/uploads/cancelled.webp');
    await sheet.getByRole('button', { name: '취소', exact: true }).click();
    await expect(page.getByText('서버 저장 필요', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: '발행 설정', exact: true }).click();
    await expect(sheet.getByText('대표이미지 추가', { exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.getByText('서버 저장 필요', { exact: true })).toHaveCount(0);
  } finally {
    await deleteWorkspacePost(page, post.id);
  }
});

test('the post menu closes on Escape, on an outside click and after a choice', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const post = await openWorkspace(page);
  try {
    const outline = page.getByRole('button', { name: '목차', exact: true });
    await postMenu(page).click();
    await expect(outline).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(outline).toHaveCount(0);
    await expect(postMenu(page)).toBeFocused();

    await postMenu(page).click();
    await page.getByPlaceholder('제목을 입력하세요').click();
    await expect(outline).toHaveCount(0);

    await choosePostMenuItem(page, '목차');
    await expect(outline).toHaveCount(0);
    await expect(page.locator('#post-tools-panel').getByRole('heading', { name: '목차', exact: true })).toBeFocused();
    // Choosing the open tool again closes it.
    await postMenu(page).click();
    await expect(outline).toHaveAttribute('aria-pressed', 'true');
    await outline.click();
    await expectPanels(page, false, false);
  } finally {
    await deleteWorkspacePost(page, post.id);
  }
});
