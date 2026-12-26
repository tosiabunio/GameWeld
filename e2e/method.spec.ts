import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('the method is open to anyone, from the sign-in page and from the top bar', async ({
  page,
}) => {
  await page.goto('/');
  // Both pages anyone can open lead to the source code.
  const source = 'https://github.com/tosiabunio/GameWeld';
  await expect(page.getByTestId('source-link')).toHaveAttribute('href', source);
  await page.getByRole('link', { name: 'How GameWeld works: the method' }).click();
  await expect(page).toHaveURL(/\/method$/);
  await expect(page.getByRole('link', { name: 'Source code on GitHub' })).toHaveAttribute(
    'href',
    source,
  );
  await expect(page.getByRole('heading', { level: 1, name: 'The GameWeld Method' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '5. Code, Assets, and Content' })).toBeVisible();
  // Nothing on it scrolls the page sideways on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );

  await page.setViewportSize({ width: 1280, height: 800 });
  await signIn(page, 'developer');
  await page.getByRole('link', { name: 'Method', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The GameWeld Method' })).toBeVisible();
  await page.getByRole('link', { name: 'GameWeld' }).click();
  await expect(page.getByTestId('profile-trigger')).toBeVisible();
});

test('sign-in and the method share the language selected before signing in', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Polski' }).click();
  await page.getByRole('link', { name: 'Jak działa GameWeld: metoda' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Metoda GameWeld' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '5. Kod, Assety i Treść' })).toBeVisible();
  await expect(page).toHaveTitle('Metoda GameWeld');
  const original = await page.locator('main.method').elementHandle();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'The GameWeld Method' })).toBeVisible();
  await expect(page).toHaveTitle('The GameWeld Method');
  await expect(page.locator('main.method')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('link', { name: 'Source code on GitHub' })).toBeVisible();
  expect(await original.evaluate((el) => el.isConnected)).toBe(true);
  await page.getByRole('link', { name: 'GameWeld', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Polski' })).toBeVisible();
});
