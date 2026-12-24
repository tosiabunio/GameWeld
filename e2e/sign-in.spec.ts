import { expect, test } from '@playwright/test';
import manifest from '../package.json' with { type: 'json' };

test('the application version stays visible across pages and on a phone', async ({ page }) => {
  const version = `v${manifest.version}`;
  const headerVersion = page.getByRole('banner').getByText(version, { exact: true });

  await page.goto('/');
  await expect(page.getByText(version, { exact: true })).toBeVisible();

  await page.getByTestId('persona-director').click();
  await expect(page.getByTestId('current-user')).toBeVisible();
  await expect(headerVersion).toBeVisible();

  await page.setViewportSize({ width: 320, height: 640 });
  await page.getByRole('link', { name: 'Demo project' }).click();
  await expect(page.getByTestId('backlog')).toBeVisible();
  await expect(headerVersion).toBeInViewport({ ratio: 1 });
  // Even the settings link next to the version must be clear of the user controls.
  await page.getByRole('link', { name: 'Project settings' }).click({ trial: true });

  await page.goto('/method');
  await expect(headerVersion).toBeInViewport({ ratio: 1 });
});

test('a persona can sign in and sees the demo project', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();

  await page.getByTestId('persona-director').click();
  await expect(page.getByTestId('current-user')).toHaveText('Dana Director');

  const card = page.getByTestId('project-card').first();
  await expect(card).toContainText('Demo project');
  await expect(card).toContainText('Your roles: Game Director');
});

test('switching persona returns to the picker and signs in as someone else', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('persona-developer').click();
  await expect(page.getByTestId('current-user')).toHaveText('Devin Developer');

  // From inside a project: the next persona starts from the projects list, not that project.
  await page.getByRole('link', { name: 'Demo project' }).click();
  await expect(page).toHaveURL(/\/projects\//);
  await page.getByRole('button', { name: 'Switch persona' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.getByTestId('persona-tester').click();
  await expect(page.getByTestId('current-user')).toHaveText('Tess Tester');
  await expect(page.getByTestId('project-card').first()).toContainText('Your roles: Tester');
});

test('a refused provider sign-in explains why, once', async ({ page }) => {
  await page.goto('/?auth_error=not_invited&email=someone%40example.com');
  await expect(page.getByRole('alert')).toContainText('someone@example.com has not been invited');
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('a mailbox code starts Google sign-in in a POST body and stays out of URLs', async ({
  page,
}) => {
  await page.route('**/api/auth/providers', async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      json: { ...(await response.json()), oidc: [{ id: 'google', label: 'Google' }] },
    });
  });
  await page.route('**/api/auth/google/start', async (route) => {
    await route.fulfill({ json: { url: '/?auth_error=account_conflict' } });
  });
  await page.goto('/?auth_error=mailbox_required');
  await expect(page.getByRole('alert')).toContainText('send a new code');
  await page.getByText('I have a mailbox confirmation code').click();
  const mailboxCode = 'a'.repeat(32);
  await page.getByLabel('Mailbox confirmation code', { exact: true }).fill(mailboxCode);
  const posted = page.waitForRequest('**/api/auth/google/start');
  await page.getByRole('button', { name: 'Confirm and sign in with Google' }).click();
  const request = await posted;
  expect(request.method()).toBe('POST');
  expect(request.postDataJSON()).toEqual({ mailboxCode });
  await expect(page.getByRole('alert')).toContainText('different account');
  await expect(page).toHaveURL(/\/$/);
});
