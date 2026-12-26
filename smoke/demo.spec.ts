import { expect, test, type Locator, type Page } from '@playwright/test';
import { openSignIn, signOut, version } from './sign-in.ts';

// Network traces of the signed-in flow would contain session cookies.
test.use({ trace: 'off' });

async function withDemo(
  page: Page,
  persona: 'developer' | 'director',
  check: (project: Locator, path: string) => Promise<void>,
) {
  // Even a regression that submits a draft must not change the shared production demo.
  const writes: string[] = [];
  await page.route(/\/api\/projects(?:[/?]|$)/, (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.continue();
    writes.push(request.method() + ' ' + new URL(request.url()).pathname);
    return route.abort();
  });

  const name = persona === 'director' ? 'Dana Director' : 'Devin Developer';
  const project = page
    .getByTestId('project-card')
    .getByRole('link', { name: 'Demo project', exact: true });

  // The daily demo reset can temporarily refuse sign-ins and replace the project IDs.
  await expect(async () => {
    await openSignIn(page);
    try {
      await test.step(`Sign in as ${name}`, async () => {
        const [login] = await Promise.all([
          page.waitForResponse(
            (r) => r.request().method() === 'POST' && r.url().endsWith('/api/auth/mock/sign-in'),
          ),
          page.getByTestId(`persona-${persona}`).click(),
        ]);
        expect(login.status()).toBe(204);
        await expect(page.getByTestId('current-user')).toHaveText(name);
        await expect(project).toBeVisible();
      });

      const path = await project.getAttribute('href');
      expect(path).toMatch(/^\/projects\/[\da-f-]+$/);
      await check(project, path!);
    } finally {
      // An offline assertion can fail before the test reconnects. Restore access for retries.
      await page.context().setOffline(false);
      await signOut(page);
    }
  }).toPass({ timeout: 120_000, intervals: [10_000, 20_000, 45_000] });
  expect(writes).toEqual([]);
}

// Keep storage contents out of the report. Each attempt must recover its own unique text.
function draftMarker(page: Page) {
  const text = 'Smoke draft ' + crypto.randomUUID();
  const stored = () =>
    page.evaluate(
      (marker) => Object.values(localStorage).some((value) => value.includes(marker)),
      text,
    );
  return { text, stored };
}

test(`gameweld.eu ${version} opens Demo project, Backlog, Breakdown and Workboard`, async ({
  page,
}) => {
  const tabs = page.getByRole('navigation', { name: 'Project sections' });
  await withDemo(page, 'developer', async (project, path) => {
    async function openTab(name: string, route: string, trigger?: Locator) {
      const tab = tabs.getByRole('link', { name, exact: true });
      // Both views read /backlog. Only the Backlog tab requests a filtered list.
      // Start listening before the click so a previous response cannot satisfy this step.
      const endpoint = '/api' + path + (route === 'board' ? '/board' : '/backlog');
      const [request] = await Promise.all([
        page.waitForRequest((req) => {
          const url = new URL(req.url());
          return (
            req.method() === 'GET' &&
            url.pathname === endpoint &&
            url.searchParams.has('state') === (route === 'backlog')
          );
        }),
        (trigger ?? tab).click(),
      ]);
      const response = await request.response();
      if (!response) throw new Error(request.failure()?.errorText ?? `No response for ${endpoint}`);
      expect(response.ok(), endpoint).toBe(true);
      await response.body();
      await expect(page).toHaveURL(`${path}/${route}`);
      await expect(tab).toHaveAttribute('aria-current', 'page');
    }

    async function openBacklog(trigger?: Locator) {
      await openTab('Backlog', 'backlog', trigger);
      await expect(page.getByRole('banner').locator('.crumb')).toHaveText('Demo project');
      const backlog = page.getByTestId('backlog');
      await expect(backlog.getByTestId('lane-must')).toBeVisible();
      await expect(backlog.getByTestId('item-card').first()).toBeVisible();
    }

    await test.step('Open Demo project on its Backlog', () => openBacklog(project));

    await test.step('Open Breakdown and wait for backlog items', async () => {
      await openTab('Breakdown', 'breakdown');
      await expect(page.getByTestId('item-nav').getByRole('link').first()).toBeVisible();
    });

    await test.step('Open Workboard and wait for board data', async () => {
      await openTab('Workboard', 'board');
      const board = page.getByTestId('workboard');
      await expect(board.getByTestId('board-counts')).toBeVisible();
      await expect(board.getByTestId(/^column-/).first()).toBeVisible();
    });

    await test.step('Return to Backlog through the project tabs', () => openBacklog());
  });
});

test(`gameweld.eu ${version} saves a draft offline and restores live updates`, async ({ page }) => {
  await withDemo(page, 'developer', async (project, path) => {
    await project.click();
    await page
      .getByTestId('backlog')
      .getByTestId('item-card')
      .first()
      .locator('a.card-title')
      .click();
    const comments = page.getByTestId('comments-block');
    const field = comments.getByRole('form', { name: 'Add comment' }).getByLabel('Comment');
    const draft = comments.getByTestId('draft-status');
    const status = page.locator('#live-status');
    const versionButton = page.locator('.topbar .app-version');
    const light = () =>
      versionButton.evaluate((el) => {
        const style = getComputedStyle(el, '::after');
        return style.content === 'none' ? '' : style.backgroundColor;
      });
    const { text, stored } = draftMarker(page);
    await expect(field).toBeEditable();
    // A previous attempt in this isolated context may have stopped before cleanup.
    await field.clear();
    await expect(draft).toHaveCount(0);
    const itemId = new URL(page.url()).pathname.split('/').at(-1);
    const itemUrl = '/api' + path + '/backlog/' + itemId;
    await expect(status).toHaveAttribute('data-connection', 'connected');
    await versionButton.focus();
    await expect(status).toBeVisible();
    await expect(status).toHaveText('Live updates connected');
    await expect.poll(light).toMatch(/^rgb\(/);
    const connected = await light();
    await field.focus();

    await test.step('Lose connectivity and save a local comment draft', async () => {
      await page.context().setOffline(true);
      await expect(status).toHaveAttribute('data-connection', 'offline');
      await expect(status).toBeVisible();
      await expect(status).toContainText('Offline');
      await expect.poll(light).not.toBe(connected);
      await expect.poll(light).toMatch(/^rgb\(/);
      await field.fill(text);
      await expect(draft.getByText('Draft saved', { exact: true })).toBeVisible();
      await expect(draft.getByText('Locally for 7 days', { exact: true })).toBeVisible();
      await expect.poll(stored).toBe(true);
    });

    await test.step('Reconnect and retain the draft through the live refresh', async () => {
      const [request] = await Promise.all([
        page.waitForRequest(itemUrl),
        page.context().setOffline(false),
        expect(status.filter({ hasText: 'Live updates restored' })).toBeVisible(),
      ]);
      const refresh = await request.response();
      if (!refresh) throw new Error(request.failure()?.errorText ?? 'No response after reconnect');
      expect(refresh.ok(), itemUrl).toBe(true);
      await refresh.body();
      await expect(status).toHaveAttribute('data-connection', 'connected');
      await expect.poll(light).toBe(connected);
      await expect(field).toHaveValue(text);
    });

    await test.step('Reload to recover the draft, then clear it locally', async () => {
      await page.reload();
      await expect(field).toHaveValue(text);
      await expect(draft.getByText('Draft restored', { exact: true })).toBeVisible();
      await expect(draft.getByText('Only in this browser', { exact: true })).toBeVisible();
      await field.clear();
      await expect(draft).toHaveCount(0);
      await expect.poll(stored).toBe(false);
      await page.reload();
      await expect(field).toHaveValue('');
      await expect(draft).toHaveCount(0);
    });
  });
});

async function checkQuickDraft(group: Locator, label: string) {
  const page = group.page();
  const field = group.getByLabel(label, { exact: true });
  const status = group.getByTestId('draft-status');
  const { text, stored } = draftMarker(page);
  await field.fill(text);
  // Wait for the local write before reloading either quick entry form.
  await expect.poll(stored).toBe(true);
  await page.reload();
  await expect(field).toHaveValue(text);
  await expect(status).toContainText('Draft restored from this browser');

  await field.clear();
  await expect.poll(stored).toBe(false);
  await expect(status).toHaveCount(0);
  await page.reload();
  await expect(field).toHaveValue('');
  await expect(status).toHaveCount(0);
}

test(`gameweld.eu ${version} recovers new drafts in Backlog, Breakdown and Workboard`, async ({
  page,
}) => {
  await withDemo(page, 'director', async (project, path) => {
    await test.step('Recover and clear a new Backlog item', async () => {
      await project.click();
      await checkQuickDraft(page.getByTestId('lane-must'), 'New item in Must Have');
    });

    await test.step('Recover and clear a new Breakdown task on the same item', async () => {
      await page
        .getByTestId('backlog')
        .getByTestId('item-card')
        .first()
        .locator('a.card-title')
        .click();
      await checkQuickDraft(page.getByTestId('tasks-code'), 'New Code task');
    });

    await test.step('Recover the Workboard title and parent, then discard the card', async () => {
      await page
        .getByRole('navigation', { name: 'Project sections' })
        .getByRole('link', { name: 'Workboard', exact: true })
        .click();
      const open = page.getByRole('button', { name: 'New Code task', exact: true });
      const form = page.getByRole('form', { name: 'New Code task' });
      const title = form.getByLabel('Title');
      const parent = form.getByLabel('Parent backlog item');
      const cancel = form.getByRole('button', { name: 'Cancel' });
      const status = form.getByTestId('draft-status');
      const { text, stored } = draftMarker(page);
      // An interrupted attempt can leave the local editor open.
      await expect(open.or(form)).toBeVisible();
      if (await form.isVisible()) await cancel.click();

      // The Director can select outside scope. Prefer a non-default parent so losing
      // the selection on reload cannot be hidden by the board's automatic choice.
      const [request] = await Promise.all([
        page.waitForRequest('/api' + path + '/backlog'),
        open.click(),
      ]);
      const backlog = await request.response();
      if (!backlog) throw new Error(request.failure()?.errorText ?? 'No parent item list');
      expect(backlog.ok(), request.url()).toBe(true);
      const items: { id: string; state: string }[] = await backlog.json();
      const initial = await parent.inputValue();
      const itemId =
        items.find((item) => item.state === 'open' && item.id !== initial)?.id ?? initial;
      expect(itemId).toBeTruthy();
      await parent.selectOption(itemId);
      await title.fill(text);
      await expect(status).toContainText('Draft saved in this browser');
      await expect.poll(stored).toBe(true);
      await page.reload();
      await expect(title).toHaveValue(text);
      await expect(parent).toHaveValue(itemId);
      await expect(status).toContainText('Draft restored from this browser');

      await cancel.click();
      await expect(open).toBeVisible();
      await expect.poll(stored).toBe(false);
      await page.reload();
      await expect(open).toBeVisible();
      await expect(form).toHaveCount(0);
    });
  });
});
