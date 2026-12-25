import { expect, test, type Locator, type Page } from '@playwright/test';
import { openSignIn, version } from './sign-in.ts';

// Network traces of the signed-in flow would contain session cookies.
test.use({ trace: 'off' });

async function withDemo(page: Page, check: (project: Locator, path: string) => Promise<void>) {
  const project = page
    .getByTestId('project-card')
    .getByRole('link', { name: 'Demo project', exact: true });

  // The daily demo reset can temporarily refuse sign-ins and replace the project IDs.
  await expect(async () => {
    await openSignIn(page);
    try {
      await test.step('Sign in as Devin Developer', async () => {
        const [login] = await Promise.all([
          page.waitForResponse(
            (r) => r.request().method() === 'POST' && r.url().endsWith('/api/auth/mock/sign-in'),
          ),
          page.getByTestId('persona-developer').click(),
        ]);
        expect(login.status()).toBe(204);
        await expect(page.getByTestId('current-user')).toHaveText('Devin Developer');
        await expect(project).toBeVisible();
      });

      const path = await project.getAttribute('href');
      expect(path).toMatch(/^\/projects\/[\da-f-]+$/);
      await check(project, path!);
    } finally {
      // An offline assertion can fail before the test reconnects. Restore access for retries.
      await page.context().setOffline(false);
      // This request shares the browser's cookies and can end the session even if the UI failed.
      const response = await page.request.post('/api/auth/sign-out', { timeout: 5_000 });
      expect(response.status()).toBe(204);
    }
  }).toPass({ timeout: 120_000, intervals: [10_000, 20_000, 45_000] });
}

test(`gameweld.eu ${version} opens Demo project, Backlog, Breakdown and Workboard`, async ({
  page,
}) => {
  const tabs = page.getByRole('navigation', { name: 'Project sections' });
  await withDemo(page, async (project, path) => {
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
  // Even a regression that submits a draft must not change the shared production demo.
  const writes: string[] = [];
  await page.route('**/api/projects/**', (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.continue();
    writes.push(request.method() + ' ' + new URL(request.url()).pathname);
    return route.abort();
  });

  await withDemo(page, async (project, path) => {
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
    const text = 'Offline smoke draft ' + crypto.randomUUID();
    // Check only this attempt's marker. Keep storage contents out of the report.
    const stored = () =>
      page.evaluate(
        (marker) => Object.values(localStorage).some((value) => value.includes(marker)),
        text,
      );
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
      await expect(draft).toContainText('Draft saved in this browser');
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
      await expect(draft).toContainText('Draft restored from this browser');
      await field.clear();
      await expect(draft).toHaveCount(0);
      await expect.poll(stored).toBe(false);
      await page.reload();
      await expect(field).toHaveValue('');
      await expect(draft).toHaveCount(0);
    });
  });
  expect(writes).toEqual([]);
});
