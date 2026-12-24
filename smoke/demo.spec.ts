import { expect, test } from '@playwright/test';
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
        await page.getByTestId('persona-developer').click();
        await expect(page.getByTestId('current-user')).toHaveText('Devin Developer');
        await expect(project).toBeVisible();
      });

      const path = await project.getAttribute('href');
      expect(path).toMatch(/^\/projects\/[\da-f-]+$/);
      async function checkTab(name: string, route: string) {
        await expect(page).toHaveURL(`${path}/${route}`);
        await expect(tabs.getByRole('link', { name, exact: true })).toHaveAttribute(
          'aria-current',
          'page',
        );
      }

      await test.step('Open Demo project on its Backlog', async () => {
        await project.click();
        await expect(page.getByRole('banner').locator('.crumb')).toHaveText('Demo project');
        await checkTab('Backlog', 'backlog');
        const backlog = page.getByTestId('backlog');
        await expect(backlog.getByTestId('lane-must')).toBeVisible();
        await expect(backlog.getByTestId('item-card').first()).toBeVisible();
      });

      await test.step('Open Breakdown and wait for backlog items', async () => {
        await tabs.getByRole('link', { name: 'Breakdown', exact: true }).click();
        await checkTab('Breakdown', 'breakdown');
        await expect(page.getByTestId('item-nav').getByRole('link').first()).toBeVisible();
      });

      await test.step('Open Workboard and wait for board data', async () => {
        await tabs.getByRole('link', { name: 'Workboard', exact: true }).click();
        await checkTab('Workboard', 'board');
        const board = page.getByTestId('workboard');
        await expect(board.getByTestId('board-counts')).toBeVisible();
        await expect(board.getByTestId(/^column-/).first()).toBeVisible();
      });

      await test.step('Return to Backlog through the project tabs', async () => {
        await tabs.getByRole('link', { name: 'Backlog', exact: true }).click();
        await checkTab('Backlog', 'backlog');
        await expect(page.getByTestId('backlog').getByTestId('lane-must')).toBeVisible();
      });
    } finally {
      // This request shares the browser's cookies and can end the session even if the UI failed.
      const response = await page.request.post('/api/auth/sign-out', { timeout: 5_000 });
      expect(response.status()).toBe(204);
    }
  }).toPass({ timeout: 120_000, intervals: [10_000, 20_000, 45_000] });
});
