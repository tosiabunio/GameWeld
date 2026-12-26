import { expect, test, type Page } from '@playwright/test';
import type { BoardView } from '@gameweld/domain';
import { expectScrollableTable, pauseDownload, signIn, taskModal } from './helpers.ts';

async function demoProject(page: Page) {
  await signIn(page, 'director');
  const link = page.getByRole('link', { name: 'Demo project', exact: true });
  await expect(link).toBeVisible();
  return (await link.getAttribute('href'))!;
}

test('project cards and overview panels fit a 320px viewport including page padding', async ({
  page,
}) => {
  const project = await demoProject(page);
  await page.setViewportSize({ width: 320, height: 640 });
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect.soft(await width()).toBe(320);
  await page.goto(project + '/overview');
  await expect(page.getByTestId('project-map')).toBeVisible();
  expect(await width()).toBe(320);
});

test('the expanded project map scrolls within the panel on a phone', async ({ page }) => {
  const project = await demoProject(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(project + '/overview');
  await page.getByText('Show the map as a table').click();
  await expectScrollableTable(page.locator('.map-table table'));
});

test('the project members table keeps the last role and actions reachable on a phone', async ({
  page,
}) => {
  const project = await demoProject(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(project + '/settings');
  const members = page.getByTestId('members-table');
  await expect(members).toBeVisible();
  expect(
    await members.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth,
    ),
  ).toBe(true);
  for (const card of await members.locator('tbody tr').all()) {
    await expect(card.getByText('Observer', { exact: true })).toBeVisible();
    await expect(card.getByText('May accept items', { exact: true })).toBeVisible();
    await expect(card.getByRole('button', { name: /^Remove / })).toBeVisible();
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

test('the Trello file picker and category shrink to the available form width', async ({ page }) => {
  const project = await demoProject(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(project + '/settings');
  const form = page.getByRole('form', { name: 'Import from Trello' });
  await expect(page.locator('.settings-transfer details')).not.toHaveAttribute('open');
  await page.locator('summary').filter({ hasText: 'Import from Trello' }).click();
  await expect(form.getByLabel('Trello export')).toBeVisible();
  expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  for (const control of await form.locator('select, input[type=file], fieldset').all()) {
    expect(await control.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(
      320,
    );
  }
});

async function createTask(page: Page) {
  await signIn(page, 'director');
  const post = async (path: string, data: object) => {
    const response = await page.request.post('/api' + path, { data });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const project = '/projects/' + (await post('/projects', { name: 'Mobile task layout' })).id;
  const item = await post(project + '/backlog', { title: 'Flight', category: 'must' });
  await post(project + '/backlog', {
    title: 'A very long destination item for the task',
    category: 'could',
  });
  const task = await post(project + '/backlog/' + item.id + '/tasks', {
    title: 'Targeting',
    category: 'code',
    description: 'Check the target.\n\n- [x] In sight\n- [ ] In range',
  });
  await post(project + '/labels', { name: 'Console', color: 'blue' });
  return project + '/tasks/' + task.id;
}

test('a Director can cancel or confirm item archiving on a phone', async ({ page }) => {
  const path = await createTask(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(path);
  await taskModal(page).getByRole('link', { name: 'Flight', exact: true }).click();
  const trigger = page.getByRole('button', { name: 'Archive item', exact: true });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: /Archive item.*Flight/ });
  await expect(dialog).toContainText('0 of 1');
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await trigger.click();
  await dialog.getByRole('button', { name: 'Archive item', exact: true }).click();
  await expect(page).toHaveURL(/\/backlog$/);
  await expect(
    page
      .getByTestId('lane-could')
      .getByRole('link', { name: 'A very long destination item for the task', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByTestId('lane-must').getByRole('link', { name: 'Flight', exact: true }),
  ).toHaveCount(0);
});

test('moving a task with long destination names does not widen the dialog', async ({ page }) => {
  const path = await createTask(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(path);
  const dialog = taskModal(page);
  const move = dialog.getByRole('button', { name: 'Move task…', exact: true });
  await move.click();
  const picker = dialog.locator('.move-popover:popover-open');
  const target = picker.getByRole('radio', { name: /A very long destination item for the task/ });
  const confirm = picker.getByRole('button', { name: 'Move task', exact: true });
  await expect(picker.getByRole('radio')).toHaveCount(1);
  await expect(confirm).toBeDisabled();
  await target.check();
  await expect(confirm).toBeEnabled();
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollLeft === 0),
  ).toBe(true);
  expect(await target.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
  const search = picker.getByRole('searchbox');
  await search.fill('Nonexistent');
  await expect(picker.getByText('No matching items')).toBeVisible();
  await expect(confirm).toBeDisabled();
  await picker.getByRole('button', { name: 'Clear search' }).click();
  await expect(target).not.toBeChecked();
  await target.check();
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker).toBeHidden();
  await expect(dialog.locator('.move-origin strong')).toHaveText('Flight');
  await move.click();
  await expect(target).not.toBeChecked();
  await search.fill('LONG DESTINATION');
  await target.check();
  await confirm.click();
  await expect(dialog.locator('.move-origin strong')).toHaveText(
    'A very long destination item for the task',
  );
  await expect(picker).toBeHidden();
});

test('loading Markdown preserves the anchored label picker, scrolling the task dismisses it', async ({
  page,
}) => {
  const path = await createTask(page);
  const markdown = pauseDownload();
  await page.route('**/RichTextMarkdown-*.js', async (route) => {
    await markdown.pending;
    await route.continue();
  });
  await page.setViewportSize({ width: 390, height: 844 });
  const dialog = taskModal(page);
  const picker = page.getByRole('group', { name: 'Labels', exact: true });
  try {
    await page.goto(path);
    await expect(dialog.locator('.description-text.plain')).toBeVisible();
    await dialog.locator('.task-meta').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await dialog.getByRole('button', { name: 'Labels', exact: true }).click();
    await expect(picker).toBeVisible();
  } finally {
    markdown.resume();
  }
  await expect(dialog.locator('.description-text li')).toHaveCount(2);
  // Let the browser deliver the scroll event caused by anchoring the new content.
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );
  await expect(picker).toBeInViewport({ ratio: 1 });
  await dialog.evaluate((el) => el.scrollBy(0, -60));
  await expect(picker).toBeHidden();
});

test('long Workboard titles wrap and the full assignee name stays accessible', async ({ page }) => {
  const project = await demoProject(page);
  const name = 'Developer' + 'W'.repeat(48);
  await page.route('/api' + project + '/board', async (route) => {
    const response = await route.fetch();
    const board: BoardView = await response.json();
    board.name = 'Sprint'.repeat(12);
    const column = board.columns[0]!;
    column.name = 'Column'.repeat(10);
    const task = board.cards[column.id]![0]!;
    task.assignee = { id: 'dev', displayName: name, avatarUrl: null };
    task.itemTitle = 'Feature'.repeat(12);
    await route.fulfill({ response, json: board });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(project + '/board');
  const card = page.getByTestId('item-card').first();
  const picker = card.getByTestId('card-assignee');
  await expect(picker).toHaveAccessibleName(new RegExp(name));
  await expect(picker.locator('.assignee-name')).toHaveCSS('text-overflow', 'ellipsis');
  for (const element of [page.locator('html'), page.locator('.lane-head').first(), card, picker]) {
    expect(await element.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await picker.click();
  await expect(page.getByRole('menuitemradio', { name: 'Unassigned' })).toBeVisible();
});

test('Escape clears the scope confirmation and preserves the Workboard header layout', async ({
  page,
}) => {
  const project = await demoProject(page);
  await page.goto(project + '/board');
  const pill = page.getByRole('button', { name: /items in scope/ });
  const header = page.locator('.board-header');
  await expect(pill).toBeVisible();
  const initial = await header.boundingBox();
  await pill.click();
  const remove = page.getByRole('button', { name: 'Remove Ranged enemy from scope' });
  await remove.click();
  const confirmation = page.getByRole('dialog', { name: 'Remove Ranged enemy from scope' });
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(page.getByTestId('scope')).toBeHidden();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await pill.click();
  await expect(remove).toBeVisible();
});
