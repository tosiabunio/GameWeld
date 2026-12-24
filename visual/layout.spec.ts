import { expect, test, type Locator, type Page } from '@playwright/test';
import { pauseDownload, taskModal } from '../e2e/helpers.ts';

// Also guard against clipping outside the screenshot and overflowing a scrollable parent.
async function fits(element: Locator) {
  await expect(element).toBeVisible();
  const box = await element.evaluate((el) => {
    const { left, right } = el.getBoundingClientRect();
    return { left, right, excess: el.scrollWidth - el.clientWidth };
  });
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(element.page().viewportSize()!.width);
  expect(box.excess).toBeLessThanOrEqual(0);
}

async function tableFits(table: Locator) {
  const frame = table.locator('..');
  await expect(table).toBeVisible();
  await fits(table.page().locator('html'));
  await expect(frame).toHaveAttribute('tabindex', '0');
  await expect(frame).toHaveCSS('overflow-x', 'auto');
  const { distance, width, total } = await frame.evaluate((el) => {
    el.scrollLeft = el.scrollWidth;
    return { distance: el.scrollLeft, width: el.clientWidth, total: el.scrollWidth };
  });
  expect(distance).toBe(total - width);
  // Chromium rounds the scroll position to integer pixels.
  const right = (el: Locator) => el.evaluate((e) => e.getBoundingClientRect().right);
  const edge = await right(frame);
  expect(edge).toBeLessThanOrEqual(table.page().viewportSize()!.width);
  expect(await right(table.locator('th').last())).toBeLessThanOrEqual(edge + 1);
}

async function snapshot(page: Page, name: string) {
  await page.mouse.move(0, 0);
  await fits(page.locator('html'));
  await expect(page.locator('.app-version')).toBeVisible();
  await expect(page).toHaveScreenshot(name + '.png');
}

async function projects(page: Page) {
  const link = page.getByRole('link', { name: 'Demo project' });
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!;
}

test.beforeEach(async ({ page, locale, colorScheme }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', locale!.slice(0, 2));
  expect(await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)).toBe(
    colorScheme === 'dark',
  );
});

test('project cards, overview and the expanded map', async ({ page }) => {
  const project = await projects(page);
  await fits(page.getByTestId('project-card'));
  await fits(page.locator('html'));
  await page.goto(project + '/overview');
  await expect(page.getByTestId('map-cell').first()).toBeVisible();
  await fits(page.locator('.overview-grid'));
  await snapshot(page, 'overview');
  await page.locator('.map-table summary').click();
  await tableFits(page.locator('.map-table table'));
});

test('project members and the Trello file picker', async ({ page }) => {
  await page.goto((await projects(page)) + '/settings');
  await tableFits(page.getByTestId('members-table'));
  const form = page.locator('form:has(fieldset.choices)');
  await fits(form);
  await expect(form.locator('input[type=file]')).toBeVisible();
  await expect(form).toHaveScreenshot('trello.png');
});

test('Workboard header after dismissing a scope confirmation', async ({ page }) => {
  await page.goto((await projects(page)) + '/board');
  const header = page.locator('.board-header');
  const trigger = page.locator('.scope-pill:has(+ .scope-popover)');
  const scope = page.getByTestId('scope');
  const remove = scope.locator('button.link').first();
  await expect(page.getByRole('link', { name: 'Targeting' })).toBeVisible();
  const initial = await header.boundingBox();
  await trigger.click();
  await remove.click();
  await expect(scope.locator('.confirm')).toBeVisible();
  expect(await header.boundingBox()).toEqual(initial);
  await page.keyboard.press('Escape');
  await expect(scope).toBeHidden();
  expect(await header.boundingBox()).toEqual(initial);
  await snapshot(page, 'workboard');
  await trigger.click();
  await expect(remove).toBeVisible();
  await expect(scope.locator('.confirm')).toHaveCount(0);
});

test('task labels, colour palettes and a long move destination', async ({ page }) => {
  await page.goto((await projects(page)) + '/board');
  const dialog = taskModal(page);
  const picker = dialog.locator('.label-popover:popover-open');
  const markdown = pauseDownload();
  await page.route('**/RichTextMarkdown-*.js', async (route) => {
    await markdown.pending;
    await route.continue();
  });
  try {
    await page.getByRole('link', { name: 'Targeting' }).click();
    await expect(dialog.locator('.description-text.plain')).toBeVisible();
    const trigger = dialog.locator('.label-add');
    await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await trigger.click();
    await expect(picker).toBeVisible();
  } finally {
    markdown.resume();
  }
  await expect(dialog.locator('.description-text li')).toHaveCount(2);
  await expect(picker.getByRole('checkbox', { checked: true })).toHaveCount(2);
  await expect(picker.locator('.label-chip')).toHaveCount(4);
  await fits(picker);
  for (const chip of await picker.locator('.label-chip').all()) await fits(chip);
  await expect(picker).toBeInViewport({ ratio: 1 });
  await snapshot(page, 'labels');
  await picker.locator('.label-row').filter({ hasText: 'Performance' }).getByRole('button').click();
  await expect(picker.getByRole('radio')).toHaveCount(16);
  await expect(picker).toBeInViewport({ ratio: 1 });
  await fits(picker);
  for (const palette of await picker.getByRole('radiogroup').all()) {
    const colours = await palette
      .getByRole('radio')
      .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor));
    expect(new Set(colours).size).toBe(8);
    expect(colours).not.toContain('rgba(0, 0, 0, 0)');
  }
  await page.keyboard.press('Escape');
  const target = dialog.locator('.form.inline select');
  const destination = target
    .locator('option')
    .filter({ hasText: 'Improve level iteration tooling' });
  await expect(destination).toHaveCount(1);
  await target.selectOption((await destination.getAttribute('value'))!);
  await target.focus();
  await fits(dialog);
  await fits(target.locator('..'));
});

test.describe('administration', () => {
  test.use({ storageState: 'test-results/admin.json' });
  test('people and the last column of projects', async ({ page }) => {
    await page.goto('/admin');
    const table = page.getByTestId('instance-people');
    await tableFits(table);
    await expect(table.locator('..')).toHaveScreenshot('people.png');
  });
});
