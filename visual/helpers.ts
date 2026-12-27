import { expect, test as base, type Locator, type Page } from '@playwright/test';

export const test = base.extend({
  page: async ({ page }, use) => {
    // Keep calendar formatting and urgency stable while leaving timers and animations running.
    await page.clock.setFixedTime(new Date('2026-01-15T12:00:00Z'));
    await use(page);
  },
});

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

// Only tests of the project list itself need to render it before visiting the project.
export function demoPath() {
  const project = process.env.VISUAL_DEMO_PATH;
  if (!project) throw new Error('Visual setup did not supply the Demo project path');
  return project;
}

// Ignore responses from earlier requests still in flight (e.g. the bell on page load).
// Arm this before the action and read the complete body, not just the headers.
export async function loadedJson(page: Page, url: string) {
  const request = await page.waitForRequest(url);
  const response = await request.response();
  if (!response) throw new Error(request.failure()?.errorText ?? `No response for ${url}`);
  expect(response.ok(), url).toBe(true);
  return response.json();
}

// Also guard against clipping outside the screenshot and overflowing a scrollable parent.
export async function fits(element: Locator) {
  await expect(element).toBeVisible();
  const box = await element.evaluate(async (el) => {
    await el.ownerDocument.fonts.ready;
    const { left, right } = el.getBoundingClientRect();
    return { left, right, excess: el.scrollWidth - el.clientWidth };
  });
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(element.page().viewportSize()!.width);
  expect(box.excess).toBeLessThanOrEqual(0);
}

export async function snapshot(page: Page, name: string, options: { fullPage?: boolean } = {}) {
  if (name === 'task' || name === 'labels') {
    const dialog = page.getByTestId('task-modal');
    await expect(dialog.locator('.launch-move')).toBeVisible();
    await expect(dialog.locator('.date-field.empty')).toBeVisible();
  }
  await page.mouse.move(0, 0);
  await fits(page.locator('html'));
  await expect(page.locator('.app-version')).toBeVisible();
  await expect(page).toHaveScreenshot(name + '.png', options);
}
