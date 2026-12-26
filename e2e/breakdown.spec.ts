import { expect, test } from '@playwright/test';
import { closeTask, signIn, switchPersona, taskModal } from './helpers.ts';

test('a Developer breaks an item down into tasks and edits one', async ({ page }) => {
  await signIn(page, 'developer');
  await page.getByRole('link', { name: 'Demo project' }).click();
  await page
    .getByTestId('lane-should')
    .getByRole('link', { name: 'Boss arena', exact: true })
    .click();

  const code = page.getByTestId('tasks-code');
  const content = page.getByTestId('tasks-content');
  await code.getByLabel('New Code task').fill('Arena gate logic');
  await code.getByRole('button', { name: 'Add' }).click();
  await expect(code.getByTestId('task-row')).toHaveCount(1);
  await content.getByLabel('New Content task').fill('Dress the arena');
  await content.getByRole('button', { name: 'Add' }).click();
  await expect(content.getByTestId('task-row')).toHaveCount(1);
  await expect(page.getByTestId('tasks-assets').getByTestId('task-row')).toHaveCount(0);
  await expect(code.getByTestId('task-row').first()).toContainText('Unplaced');
  await expect(page.getByText('0/2 tasks complete')).toBeVisible();

  // Open the task, dismiss the prompt, assign and describe it.
  await code.getByRole('link', { name: 'Arena gate logic' }).click();
  const task = taskModal(page);
  await task.getByRole('button', { name: 'Edit task' }).click();
  await expect(task.getByTestId('prompt-task-description')).toBeVisible();
  await task.getByRole('button', { name: 'Dismiss writing prompt' }).click();
  await expect(task.getByTestId('prompt-task-description')).toHaveCount(0);
  await task.getByTestId('task-assignee').click();
  await task.getByRole('menuitemradio', { name: 'Devin Developer' }).click();
  await expect(task.getByRole('status')).toHaveText('Assigned to Devin Developer.');
  await task.getByLabel('Description').fill('Gate closes when the boss wakes up.');
  await task.getByRole('button', { name: 'Save' }).click();
  await expect(task.getByText('Saved.')).toBeVisible();
  await expect(task.getByRole('heading', { name: 'Game Director actions' })).toHaveCount(0);

  // The window closes onto the item it was opened over; the assignee shows on the task row
  // without a reload.
  await closeTask(page);
  await expect(page).toHaveURL(/\/breakdown\/[0-9a-f-]+$/);
  await expect(page.getByTestId('item-nav').getByRole('link', { name: /Boss arena/ })).toHaveClass(
    /active/,
  );
  await expect(page.getByTestId('tasks-code').getByTestId('card-assignee')).toHaveAccessibleName(
    'Assignee of Arena gate logic: Devin Developer',
  );

  // Switching categories edits the same draft as the title and description.
  await code.getByRole('link', { name: 'Arena gate logic' }).click();
  const picker = task.getByRole('button', { name: /^Category · / });
  await picker.click();
  const options = task.getByRole('menu', { name: 'Task category' });
  await expect(options.getByRole('menuitemradio', { name: 'Code', checked: true })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(options.getByRole('menuitemradio', { name: 'Assets' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(picker).toHaveText('Assets');
  await task.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(picker).toHaveText('Code');
  await picker.click();
  await options.getByRole('menuitemradio', { name: 'Content' }).click();
  await task.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(task.getByText('Saved.')).toBeVisible();
  await closeTask(page);
  await expect(content.getByRole('link', { name: 'Arena gate logic' })).toBeVisible();
});

test('a placed task shows its board and column; a Director sees delete and reparent actions', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'Demo project' }).click();
  await page
    .getByTestId('lane-must')
    .getByRole('link', { name: 'Ranged enemy', exact: true })
    .click();
  const row = page.getByTestId('tasks-code').getByTestId('task-row').first();
  await expect(row).toContainText('On September production · To Do · Code');
  await page.getByRole('button', { name: 'Archive item', exact: true }).click();
  const blocked = page.getByRole('dialog', { name: /Archiving blocked.*Ranged enemy/ });
  await expect(blocked).toContainText('September production');
  await expect(blocked.getByRole('link')).toHaveCount(3);
  await expect(blocked.getByRole('button', { name: 'Archive item' })).toHaveCount(0);
  await blocked.getByRole('button', { name: 'Show tasks' }).click();
  await expect(blocked).toBeHidden();
  await expect(page.locator('#tasks-heading')).toBeFocused();
  // A click anywhere on the row opens the task, not only one on its title.
  await row.locator('.card-meta').click({ position: { x: 2, y: 2 } });
  const task = taskModal(page);
  const category = task.getByRole('button', { name: 'Category · Code' });
  await expect(category).toBeDisabled();
  await expect(category).toHaveAccessibleDescription(
    'The category is locked while this task is on a Workboard.',
  );
  await expect(task.getByRole('heading', { name: 'Game Director actions' })).toBeVisible();
  const remove = task.getByRole('button', { name: 'Delete task', exact: true });
  await remove.click();
  const confirmation = page.getByRole('dialog', { name: /^Confirm deleting / });
  await expect(confirmation).toContainText('September production');
  await expect(confirmation).toContainText('Ranged enemy');
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await expect(task).toBeVisible();
  await remove.click();
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirmation).toBeHidden();
  await expect(remove).toBeVisible();
});

test('a task is finished without a Workboard, from its row or its window, by whoever may', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Finishing project');
  await page.getByRole('button', { name: 'Create project' }).click();
  const member = page.getByRole('form', { name: 'Add member' });
  await member.getByLabel('Email').fill('developer@gameweld.local');
  await member.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByTestId('member-developer@gameweld.local')).toBeVisible();
  await page.getByRole('link', { name: 'Backlog', exact: true }).click();
  const must = page.getByTestId('lane-must');
  await must.getByLabel('New item in Must Have').fill('Credits');
  await must.getByRole('button', { name: 'Add', exact: true }).click();
  await must.getByRole('link', { name: 'Credits', exact: true }).click();
  const code = page.getByTestId('tasks-code');
  for (const [i, title] of ['Scroll text', 'Music cue'].entries()) {
    await code.getByLabel('New Code task').fill(title);
    await code.getByRole('button', { name: 'Add' }).click();
    await expect(code.getByTestId('task-row')).toHaveCount(i + 1);
  }
  const breakdown = page.url();

  // Complete from the card menu without a Workboard.
  const first = code.getByTestId('task-row').filter({ hasText: 'Scroll text' });
  await first.getByRole('button', { name: 'Scroll text actions' }).click();
  await first.getByRole('button', { name: 'Mark Scroll text complete' }).click();
  await expect(first.getByText('Complete', { exact: true })).toBeVisible();
  await first.getByRole('button', { name: 'Scroll text actions' }).click();
  await expect(first.getByRole('button', { name: 'Mark Scroll text complete' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByText('1/2 tasks complete')).toBeVisible();

  // From the task's window; finishing the last task makes the item ready for review, and the
  // window offers the way back.
  await code.getByRole('link', { name: 'Music cue' }).click();
  const task = taskModal(page);
  await task.getByRole('button', { name: 'Mark complete' }).click();
  await expect(task.locator('.badge.done').filter({ hasText: /^Complete$/ })).toBeVisible();
  await expect(task.getByRole('button', { name: 'Reopen task' })).toBeVisible();
  await closeTask(page);
  await expect(
    page.getByRole('article').getByText('Ready for Review', { exact: true }),
  ).toBeVisible();

  // With Done restricted to Testers, a Developer is offered neither.
  await page.getByRole('link', { name: 'Project settings' }).click();
  await page.getByTestId('done-restricted').check();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await page.goto(breakdown);
  await page.getByTestId('tasks-code').getByLabel('New Code task').fill('Outro');
  await page.getByTestId('tasks-code').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByTestId('tasks-code').getByRole('link', { name: 'Outro' })).toBeVisible();
  await switchPersona(page, 'developer');
  await page.goto(breakdown);
  const outro = page.getByTestId('task-row').filter({ hasText: 'Outro' });
  await outro.getByRole('button', { name: 'Outro actions' }).click();
  await expect(outro.getByRole('button', { name: 'Open details' })).toBeVisible();
  await expect(outro.getByRole('button', { name: 'Mark Outro complete' })).toHaveCount(0);
  await outro.getByRole('button', { name: 'Open details' }).click();
  await expect(taskModal(page).getByRole('heading', { name: 'Outro' })).toBeVisible();
  await expect(taskModal(page).getByRole('button', { name: 'Mark complete' })).toHaveCount(0);
});
