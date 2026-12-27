import { expect, type Locator } from '@playwright/test';
import type { BoardView } from '@gameweld/domain';
import { pauseDownload, taskModal } from '../e2e/helpers.ts';
import { demoPath, fits, openPage, projects, snapshot, test } from './helpers.ts';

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
  expect(project).toBe(demoPath());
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
  await openPage(page, demoPath() + '/settings');
  const members = page.getByTestId('members-table');
  await tableFits(members);
  await fits(members.locator('..'));
  await page.locator('.settings-transfer summary').click();
  const form = page.locator('form:has(fieldset.choices)');
  await fits(form);
  await expect(form.locator('input[type=file]')).toBeVisible();
  await expect(form).toHaveScreenshot('trello.png');
});

test('draft and connection messages fit the project settings screen', async ({ page, locale }) => {
  await openPage(page, demoPath() + '/settings');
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
  // Exercise a crowded card without changing the project shared by other browser variants.
  await page.route('**/api/projects/*/board', async (route) => {
    const response = await route.fetch();
    const board: BoardView = await response.json();
    // The database stamps scope entries at seed time, outside the browser clock.
    for (const item of board.scope) item.addedAt = '2026-12-26T12:00:00Z';
    const task = Object.values(board.cards)
      .flat()
      .find((card) => card.title === 'Targeting')!;
    task.assignee = { id: 'dev', displayName: 'Devin Developer', avatarUrl: null };
    task.blocked = true;
    task.dueDate = '2026-01-12';
    task.checklist = { done: 2, total: 5 };
    await route.fulfill({ response, json: board });
  });
  await openPage(page, demoPath() + '/board');
  const header = page.locator('.board-header');
  const trigger = page.locator('.scope-pill:has(+ .scope-popover)');
  const scope = page.getByTestId('scope');
  const remove = scope.locator('.scope-panel-remove').first();
  await expect(page.getByRole('link', { name: 'Targeting' })).toBeVisible();
  const card = page.getByTestId('item-card').filter({ hasText: 'Targeting' });
  await fits(card);
  await fits(card.locator('.card-bottom'));
  await fits(card.locator('.assignee-name'));
  await expect(card.locator('.due-date.overdue')).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const initial = await header.boundingBox();
  await trigger.click();
  await fits(scope);
  await snapshot(page, 'scope');
  await remove.click();
  const confirmation = page.locator('.scope-remove-dialog[open]');
  await expect(confirmation).toBeVisible();
  await fits(confirmation);
  await expect(confirmation).toBeInViewport({ ratio: 1 });
  await snapshot(page, 'remove-scope');
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(scope).toBeHidden();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await expect(page.getByTestId('requests')).toHaveCount(1);
  await snapshot(page, 'workboard');
  await trigger.click();
  await expect(remove).toBeVisible();
  await expect(confirmation).toHaveCount(0);
});

test('task labels, colour palettes and a long move destination', async ({ page }) => {
  await openPage(page, demoPath() + '/board');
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
  for (const trigger of [
    picker.locator('.label-row').filter({ hasText: 'Performance' }).getByRole('button'),
    picker.locator('.label-create'),
  ]) {
    await trigger.click();
    await expect(picker.getByRole('radio')).toHaveCount(8);
    await expect(picker).toBeInViewport({ ratio: 1 });
    await fits(picker);
    const palette = picker.getByRole('radiogroup');
    const colours = await palette
      .getByRole('radio')
      .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor));
    expect(new Set(colours).size).toBe(8);
    expect(colours).not.toContain('rgba(0, 0, 0, 0)');
    await picker.locator('.action-foot button:not(.primary):not(.label-remove)').click();
  }
  await page.keyboard.press('Escape');
  await expect(picker).toBeHidden();
  const due = dialog.locator('button.date-field');
  await due.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await due.click();
  const calendar = dialog.locator('.task-calendar:popover-open');
  await expect(calendar.locator('.day[aria-current="date"]')).toHaveText('15');
  await fits(calendar);
  await fits(calendar.locator('.date-grid'));
  await expect(calendar).toBeInViewport({ ratio: 1 });
  await snapshot(page, 'calendar');
  await page.keyboard.press('Escape');
  await expect(calendar).toBeHidden();
  const move = dialog.locator('.launch-move');
  await move.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await move.click();
  const panel = dialog.locator('.move-popover:popover-open');
  await expect(panel.getByRole('radio')).toHaveCount(3);
  const target = panel.getByRole('radio', { name: /Improve level iteration tooling/ });
  await target.check();
  await expect(target).toBeChecked();
  await fits(dialog);
  await fits(panel);
  await fits(target.locator('..'));
  await expect(panel).toBeInViewport({ ratio: 1 });
  await snapshot(page, 'move');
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
