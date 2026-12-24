import { expect, test, type Locator, type Page } from '@playwright/test';

export async function openPage(page: Page, path: string) {
  const { locale, colorScheme } = test.info().project.use;
  await page.goto(path);
  await expect(page.locator('html')).toHaveAttribute('lang', locale!.slice(0, 2));
  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(
    colorScheme === 'dark',
  );
}

export async function projects(page: Page) {
  await openPage(page, '/');
  const link = page.getByRole('link', { name: 'Demo project' });
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!;
}

// Also guard against clipping outside the screenshot and overflowing a scrollable parent.
export async function fits(element: Locator) {
  await expect(element).toBeVisible();
  const box = await element.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect();
    return { left, right, excess: el.scrollWidth - el.clientWidth };
  });
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(element.page().viewportSize()!.width);
  expect(box.excess).toBeLessThanOrEqual(0);
}

export async function snapshot(page: Page, name: string, options: { fullPage?: boolean } = {}) {
  await page.mouse.move(0, 0);
  await fits(page.locator('html'));
  await expect(page.locator('.app-version')).toBeVisible();
  await expect(page).toHaveScreenshot(name + '.png', options);
}
