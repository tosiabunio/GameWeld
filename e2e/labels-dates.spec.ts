import { expect, test } from '@playwright/test';
import {
  activateFromBacklog,
  closeTask,
  createWorkboard,
  signIn,
  switchPersona,
  taskModal,
} from './helpers.ts';

test.use({ timezoneId: 'America/Los_Angeles' });

test('the label picker keeps names readable and all eight colours visible', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await signIn(page, 'director');
  await page.setViewportSize({ width: 320, height: 440 });
  const post = async (path: string, data: object) => {
    const response = await page.request.post('/api' + path, { data });
    expect(response.ok()).toBe(true);
    return response.json();
  };
  const project = '/projects/' + (await post('/projects', { name: 'Label picker' })).id;
  const item = await post(project + '/backlog', { title: 'Levels', category: 'must' });
  const task = await post(project + '/backlog/' + item.id + '/tasks', {
    title: 'Lighting',
    category: 'assets',
  });
  await post(project + '/labels', { name: 'Performance', color: 'orange' });
  await post(project + '/labels', { name: 'W'.repeat(40), color: 'teal' });
  await page.goto(project + '/tasks/' + task.id);
  const trigger = taskModal(page).getByRole('button', { name: 'Labels', exact: true });
  await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await trigger.click();
  const picker = page.getByRole('group', { name: 'Labels', exact: true });
  const checkbox = picker.getByRole('checkbox', { name: 'Performance' });
  await expect(checkbox).toBeVisible();
  expect.soft(await checkbox.boundingBox()).toMatchObject({ width: 16, height: 16 });
  const chips = picker.locator('.label-chip');
  await expect(chips).toHaveCount(2);
  for (const chip of await chips.all()) {
    expect.soft(await chip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  expect.soft(await picker.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  // Both the new label form and the inline editor use the same palette.
  await picker.getByRole('button', { name: 'Edit label Performance' }).click();
  const palettes = picker.getByRole('radiogroup');
  await expect(palettes).toHaveCount(2);
  await expect(picker).toBeInViewport({ ratio: 1 });
  for (const palette of await palettes.all()) {
    const colours = await palette
      .getByRole('radio')
      .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor));
    expect.soft(new Set(colours).size).toBe(8);
    expect.soft(colours).not.toContain('rgba(0, 0, 0, 0)');
  }
});

test('a card carries labels, a date, and a blocked flag; the Workboard has an end date', async ({
  page,
}) => {
  // March 7 at 23:59:59 in Los Angeles. UTC is already March 8, the day DST starts.
  await page.clock.setFixedTime(new Date('2026-03-08T07:59:59Z'));
  await page.setViewportSize({ width: 1600, height: 900 });
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Labels project');
  await page.getByRole('button', { name: 'Create project' }).click();
  const member = page.getByRole('form', { name: 'Add member' });
  await member.getByLabel('Email').fill('developer@gameweld.local');
  await member.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByTestId('member-developer@gameweld.local')).toBeVisible();
  await page.getByRole('link', { name: 'Backlog', exact: true }).click();
  const must = page.getByTestId('lane-must');
  await must.getByLabel('New item in Must Have').fill('Boss fight');
  await must.getByRole('button', { name: 'Add', exact: true }).click();
  await must.getByRole('link', { name: 'Boss fight', exact: true }).click();
  const code = page.getByTestId('tasks-code');
  for (const [i, title] of ['Phase one', 'Phase two'].entries()) {
    await code.getByLabel('New Code task').fill(title);
    await code.getByRole('button', { name: 'Add' }).click();
    await expect(code.getByTestId('task-row')).toHaveCount(i + 1);
  }
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Boss fight');
  const board = page.url();

  // A Developer labels a task, making the label on the way; it goes onto the task at once.
  await switchPersona(page, 'developer');
  await page.goto(board);
  const card = page.getByTestId('item-card').filter({ hasText: 'Phase two' });
  await card.click({ position: { x: 6, y: 6 } });
  const task = taskModal(page);
  await task.getByRole('button', { name: 'Labels', exact: true }).click();
  const labels = page.getByRole('group', { name: 'Labels', exact: true });
  await expect(labels).toContainText('No labels in this project yet.');
  await labels.getByLabel('New label name').fill('Bug');
  await labels.getByRole('radio', { name: 'red' }).click();
  await labels.getByRole('button', { name: 'Add label' }).click();
  await expect(labels.getByRole('checkbox', { name: 'Bug' })).toBeChecked();
  // Renaming and deleting are a Director's.
  await expect(labels.getByRole('button', { name: 'Edit label Bug' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(task.locator('.label-field > .label-chip')).toHaveText(['Bug']);

  // Today is still due soon even though it is yesterday in UTC.
  await task.getByLabel('Due date').fill('2026-03-07');
  await expect(task.locator('.due-date')).toHaveClass(/soon/);
  await task.getByLabel('Due date').fill('2026-03-06');
  await expect(task.locator('.due-date')).toHaveClass(/overdue/);
  await task.getByRole('button', { name: 'Flag as blocked…' }).click();
  await task.getByLabel('Why the task is blocked').fill('Waiting for the rig');
  await task.getByLabel('Why the task is blocked').press('Enter');
  await expect(task.locator('.blocked-field')).toContainText('Waiting for the rig');
  // Flagging did not submit or close anything around it.
  await expect(task.getByRole('heading', { name: 'Phase two' })).toBeVisible();
  await closeTask(page);

  // The card says all three.
  await expect(card.locator('.label-chip')).toHaveText(['Bug']);
  await expect(card.locator('.label-chip')).toHaveClass(/label-red/);
  await expect(card.getByText('Blocked', { exact: true })).toBeVisible();
  await expect(card.locator('.due-date')).toHaveClass(/overdue/);

  // The Workboard filters by them.
  const cards = page.getByTestId('workboard').getByTestId('item-card');
  await page.getByRole('button', { name: 'Filters', exact: true }).click();
  const menu = page.getByRole('group', { name: 'Filters', exact: true });
  await menu.getByLabel('Blocked only').check();
  await expect(cards).toHaveText([/Phase two/]);
  await menu.getByLabel('Blocked only').uncheck();
  await menu.getByLabel('Label').selectOption({ label: 'Bug' });
  await expect(cards).toHaveText([/Phase two/]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(cards).toHaveCount(2);

  // The Directors heard about the block. A Director recolours the label and sets the board's end.
  await switchPersona(page, 'director');
  await page.goto(board);
  await page.getByRole('button', { name: /^Notifications/ }).click();
  await expect(
    page
      .getByTestId('notifications')
      .getByRole('link')
      .filter({ hasText: 'Labels project' })
      .first(),
  ).toContainText('Devin Developer flagged Phase two as blocked');
  await page.keyboard.press('Escape');

  await card.click({ position: { x: 6, y: 6 } });
  await task.getByRole('button', { name: 'Labels', exact: true }).click();
  await labels.getByRole('button', { name: 'Edit label Bug' }).click();
  await labels.getByLabel('Label name', { exact: true }).fill('Defect');
  await labels.locator('.label-edit').getByRole('radio', { name: 'purple' }).click();
  await labels.getByRole('button', { name: 'Save' }).click();
  await expect(labels.getByRole('checkbox', { name: 'Defect' })).toBeChecked();
  await page.keyboard.press('Escape');
  // Finishing the task lifts the block.
  await task.getByRole('button', { name: 'Mark complete' }).click();
  await expect(task.locator('.blocked-field')).toContainText('No');
  await closeTask(page);
  await expect(card.locator('.label-chip')).toHaveText(['Defect']);
  await expect(card.locator('.label-chip')).toHaveClass(/label-purple/);
  await expect(card.getByText('Blocked', { exact: true })).toHaveCount(0);
  await expect(card.locator('.due-date')).not.toHaveClass(/overdue/);

  const end = page.getByTestId('board-end');
  await expect(end).toHaveText('Set an end date');
  await end.click();
  // Ten calendar days span only 239 hours across the spring clock change.
  await page.getByLabel('The Workboard ends on').fill('2026-03-17');
  await page.keyboard.press('Escape');
  await expect(end).toContainText('10 days left');
  // Someone who does not manage the board sees the date, not a control.
  await switchPersona(page, 'developer');
  await page.goto(board);
  await expect(page.getByTestId('board-end')).toContainText('10 days left');
  await expect(page.getByRole('button', { name: /10 days left/ })).toHaveCount(0);
});
