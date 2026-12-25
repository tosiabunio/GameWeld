import { expect, type Locator } from '@playwright/test';
import { pauseDownload, taskModal } from '../e2e/helpers.ts';
import { fits, openPage, projects, snapshot, test } from './helpers.ts';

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
  // Firefox reports fractional scrollLeft even though the two widths are integers.
  expect(Math.abs(distance - (total - width))).toBeLessThan(1);
  const right = (el: Locator) => el.evaluate((e) => e.getBoundingClientRect().right);
  const edge = await right(frame);
  expect(edge).toBeLessThanOrEqual(table.page().viewportSize()!.width);
  expect(await right(table.locator('th').last())).toBeLessThanOrEqual(edge + 1);
}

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

test('draft and connection messages fit the project settings screen', async ({ page, locale }) => {
  await page.goto((await projects(page)) + '/settings');
  const description = page.locator('textarea').first();
  await description.fill('Local draft');
  const draft = page.getByTestId('draft-status');
  await expect(draft).toContainText(locale === 'pl-PL' ? 'Szkic zapisany' : 'Draft saved');
  await fits(draft);
  page.once('dialog', (dialog) => dialog.accept());
  await page.reload();
  await expect(description).toHaveValue('Local draft');
  await expect(draft).toContainText(locale === 'pl-PL' ? 'Przywrócono szkic' : 'Draft restored');
  await fits(draft);

  const status = page.locator('#live-status');
  const version = page.locator('.topbar .app-version');
  await expect(status).toHaveAttribute('data-connection', 'connected');
  await version.focus();
  await fits(status);
  await expect
    .poll(() => version.evaluate((el) => getComputedStyle(el, '::after').content))
    .toBe('""');
  await description.focus();
  await page.context().setOffline(true);
  await expect(status).toHaveAttribute('data-connection', 'offline');
  await fits(status);
  await fits(page.locator('html'));
});

test('Workboard header after dismissing a scope confirmation', async ({ page }) => {
  await page.goto((await projects(page)) + '/board');
  const header = page.locator('.board-header');
  const trigger = page.locator('.scope-pill:has(+ .scope-popover)');
  const scope = page.getByTestId('scope');
  const remove = scope.locator('button.link').first();
  await expect(page.getByRole('link', { name: 'Targeting' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const initial = await header.boundingBox();
  await trigger.click();
  await remove.click();
  await expect(scope.locator('.confirm')).toBeVisible();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await page.keyboard.press('Escape');
  await expect(scope).toBeHidden();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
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
  await expect(picker).toBeHidden();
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
    await openPage(page, '/admin');
    const table = page.getByTestId('instance-people');
    await tableFits(table);
    await expect(table.locator('..')).toHaveScreenshot('people.png');
  });
});
