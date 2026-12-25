import { expect, test, type Locator } from '@playwright/test';
import { openSignIn, version } from './sign-in.ts';

// Network traces of the signed-in flow would contain session cookies.
test.use({ trace: 'off' });

test(`gameweld.eu ${version} opens Demo project, Backlog, Breakdown and Workboard`, async ({
  page,
}) => {
  const tabs = page.getByRole('navigation', { name: 'Project sections' });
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
        if (!response)
          throw new Error(request.failure()?.errorText ?? `No response for ${endpoint}`);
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
    } finally {
      // This request shares the browser's cookies and can end the session even if the UI failed.
      const response = await page.request.post('/api/auth/sign-out', { timeout: 5_000 });
      expect(response.status()).toBe(204);
    }
  }).toPass({ timeout: 120_000, intervals: [10_000, 20_000, 45_000] });
});
