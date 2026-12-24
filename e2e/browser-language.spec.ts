import { expect, test, type Page } from '@playwright/test';
import { pauseDownload } from './helpers.ts';

test.use({ locale: 'de-DE' });

function changeBrowserLanguages(page: Page, languages: string[]) {
  return page.evaluate((value) => {
    Object.defineProperty(navigator, 'languages', { value, configurable: true });
    window.dispatchEvent(new Event('languagechange'));
  }, languages);
}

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

  const auto = bar.getByRole('button', { name: /^Auto/ });
  await auto.press('Enter');
  await expect(auto).toBeFocused();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await expect(next.locator('html')).toHaveAttribute('lang', 'pl');
  expect(await next.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();
  await next.reload();
  await expect(bar.getByRole('button', { name: 'Polski' })).toHaveAttribute('aria-current', 'true');
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
});

test('Auto on sign-in follows the current browser list and keeps following it in place', async ({
  page,
}) => {
  await page.goto('/');
  const auto = page.getByRole('button', { name: /^Auto/ });
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  const original = await page.evaluateHandle(() => document);
  // The viewer can explicitly keep English even when it is already the detected language.
  await page.getByRole('button', { name: 'English' }).click();
  await changeBrowserLanguages(page, ['de-DE', 'pl-PL', 'en-GB']);
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBe('en');

  await auto.click();
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
  await expect(auto).toHaveAccessibleName('Automatycznie (język przeglądarki)');
  await changeBrowserLanguages(page, ['en-GB', 'pl-PL']);
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();
  expect(await original.evaluate((doc) => doc === document)).toBe(true);
});

test('the Method page can clear a saved choice even when the language stays the same', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'English' }).click();
  await page.goto('/method');
  const auto = page.getByRole('button', { name: 'Automatic (browser language)' });
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();
  await changeBrowserLanguages(page, ['pl-PL']);
  await expect(page.getByRole('heading', { level: 1, name: 'Metoda GameWeld' })).toBeVisible();
});

test('a failed download when returning to Auto preserves the manual choice', async ({ page }) => {
  await page.route('**/assets/pl-*.js', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'English' }).click();
  await changeBrowserLanguages(page, ['pl-PL']);
  const auto = page.getByRole('button', { name: /^Auto/ });
  await auto.click();
  await expect(page.getByRole('alert')).toHaveText('Could not load Polish.');
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBe('en');
});

test('Auto can clear a saved language whose dictionary failed to load on startup', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('gameweld:lang', 'pl'));
  await page.route('**/assets/pl-*.js', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText('Could not load Polish.');
  const auto = page.getByRole('button', { name: /^Auto/ });
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBeNull();
});

test('a manual choice supersedes a pending automatic language change', async ({ page }) => {
  const delayed = pauseDownload();
  const asset = '**/assets/pl-*.js';
  await page.route(asset, async (route) => {
    await delayed.pending;
    await route.continue();
  });
  await page.goto('/');
  const english = page.getByRole('button', { name: 'English' });
  await english.click();
  await changeBrowserLanguages(page, ['pl-PL']);
  const auto = page.getByRole('button', { name: /^Auto/ });
  const requested = page.waitForRequest(asset);
  await auto.click();
  await requested;
  await english.click();
  const loaded = page.waitForResponse(asset);
  delayed.resume();
  await loaded;
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  expect(await page.evaluate(() => localStorage.getItem('gameweld:lang'))).toBe('en');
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
