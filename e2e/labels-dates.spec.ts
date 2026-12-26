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

  const search = picker.getByRole('searchbox');
  await search.fill('PERF');
  await expect(chips).toHaveText(['Performance']);
  await search.fill('missing');
  await expect(picker.getByRole('status')).toHaveText('No matching labels');
  await picker.getByRole('button', { name: 'Clear search' }).click();
  await expect(chips).toHaveCount(2);

  // The two forms use the same palette, one at a time.
  for (const name of ['Add label', 'Edit label Performance']) {
    await picker.getByRole('button', { name, exact: true }).click();
    const palette = picker.getByRole('radiogroup');
    await expect(palette).toHaveCount(1);
    await expect(picker).toBeInViewport({ ratio: 1 });
    const colours = await palette
      .getByRole('radio')
      .evaluateAll((buttons) => buttons.map((button) => getComputedStyle(button).backgroundColor));
    expect.soft(new Set(colours).size).toBe(8);
    expect.soft(colours).not.toContain('rgba(0, 0, 0, 0)');
    await picker.getByRole('textbox').fill('Revised');
    await palette.getByRole('radio', { name: 'purple' }).click();
    await expect(picker.locator('.label-preview .label-purple')).toHaveText('Revised');
    await picker.getByRole('button', { name: 'Cancel' }).click();
  }
  await picker.getByRole('button', { name: 'Edit label Performance' }).click();
  await picker.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(picker).toContainText('This action cannot be undone.');
  await picker.getByRole('button', { name: 'Cancel' }).click();
  await expect(picker.getByRole('textbox')).toHaveValue('Performance');
  await picker.getByRole('button', { name: 'Delete', exact: true }).click();
  await picker.getByRole('button', { name: 'Delete label', exact: true }).click();
  await expect(chips).toHaveText(['W'.repeat(40)]);
});

test('a card carries labels, a date, and a blocked flag; the Workboard has an end date', async ({
  page,
}) => {
  // March 7 at 23:59:59 in Los Angeles. UTC is already March 8, the day DST starts.
  await page.clock.setFixedTime(new Date('2026-03-08T07:59:59Z'));
  await page.setViewportSize({ width: 1600, height: 900 });
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Labels project');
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
  await labels.getByRole('button', { name: 'Add label' }).click();
  await labels.getByLabel('New label name').fill('Bug');
  await labels.getByRole('radio', { name: 'red' }).click();
  await labels.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(labels.getByRole('checkbox', { name: 'Bug' })).toBeChecked();
  // Renaming and deleting are a Director's.
  await expect(labels.getByRole('button', { name: 'Edit label Bug' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(task.locator('.label-field > .label-chip')).toHaveText(['Bug']);

  // Today is still due soon even though it is yesterday in UTC.
  const due = task.getByRole('button', { name: 'Due date', exact: true });
  const calendar = task.locator('.task-calendar:popover-open');
  await due.click();
  await calendar.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(task.locator('.due-date')).toHaveClass(/soon/);
  await expect(due.locator('.date-badge')).toHaveText('Today');
  await due.click();
  await calendar.getByRole('button', { name: 'In a week' }).click();
  await expect(due.locator('.date-text')).toHaveText('Mar 14, 2026');
  await due.click();
  await calendar.getByRole('button', { name: 'Clear date' }).click();
  await expect(due).toHaveText('Set due date');
  await due.click();
  const manual = calendar.getByRole('textbox');
  await manual.fill('02/30/2026');
  await manual.press('Enter');
  await expect(manual).toHaveAttribute('aria-invalid', 'true');
  await manual.fill('03/06/2026');
  await manual.press('Enter');
  await expect(due.locator('.date-badge')).toHaveText('1 day overdue');
  await expect(task.locator('.due-date')).toHaveClass(/overdue/);
  const block = task.getByRole('button', { name: 'Block…', exact: true });
  const blocker = task.locator('.block-popover:popover-open');
  const reason = blocker.getByRole('textbox', { name: 'Reason (optional)' });
  await block.click();
  await expect(reason).toBeFocused();
  await reason.fill('Discard me');
  await blocker.getByRole('button', { name: 'Cancel' }).click();
  await expect(blocker).toBeHidden();
  await block.click();
  await expect(reason).toHaveValue('');
  await expect(reason).toHaveAttribute('maxlength', '500');
  await reason.fill('Waiting for the rig');
  await reason.press('End');
  await reason.press('Enter');
  await reason.pressSequentially('Animation pending');
  await expect(reason).toHaveValue('Waiting for the rig\nAnimation pending');
  await expect(blocker.locator('.block-caption')).toContainText('37 / 500');
  await blocker.getByRole('button', { name: 'Block task' }).click();
  await expect(task.locator('.block-reason')).toHaveText('Waiting for the rig Animation pending');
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
  await task.getByRole('button', { name: 'Unblock' }).click();
  await expect(task.locator('.block-reason')).toHaveCount(0);
  await block.click();
  await reason.press('Control+Enter');
  await expect(task.locator('.block-reason')).toHaveText('No reason provided.');
  // Finishing the task lifts the block.
  await task.getByRole('button', { name: 'Mark complete' }).click();
  await expect(task.locator('.block-status')).toHaveText('Not blocked');
  await expect(block).toHaveCount(0);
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
