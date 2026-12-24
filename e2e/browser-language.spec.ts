import { expect, test } from '@playwright/test';

test.use({ locale: 'de-DE' });

test('the first supported browser language applies until the viewer makes a choice', async ({
  context,
  page,
}) => {
  await context.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { value: ['de-DE', 'pl-PL', 'en-GB'] });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await page.close();

  const next = await context.newPage();
  await next.goto('/');
  await expect(next.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await next.getByTestId('persona-director').click();
  const bar = next.getByRole('banner');
  await expect(bar.getByRole('button', { name: 'English' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('English takes precedence when it comes before Polish in the list', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { value: ['de-DE', 'en-GB', 'pl-PL'] });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
});

test('invalid saved and browser languages do not mask a later match', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('gameweld:lang', 'unknown');
    Object.defineProperty(navigator, 'languages', { value: ['de-DE', 'en-', 'PL-pl'] });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
});

test('the browser’s single language applies when its list is empty', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'languages', { value: [] });
    Object.defineProperty(navigator, 'language', { value: 'pl-PL' });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
});

test('English is the fallback when the browser requests no supported language', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();
});
