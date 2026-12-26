import { expect, test, type Page } from '@playwright/test';
import {
  activateFromBacklog,
  closeTask,
  createWorkboard,
  dropFile,
  expectCoverFrame,
  moveByKeyboard,
  saveMove,
  signIn,
  switchPersona,
  taskModal,
  TINY_PNG,
} from './helpers.ts';

async function createProjectWithItems(page: Page, name: string) {
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Workboard scope limit').fill('1');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('link', { name: 'Backlog' }).click();
  const must = page.getByTestId('lane-must');
  for (const title of ['Ranged enemy', 'Flying enemy']) {
    await must.getByLabel('New item in Must Have').fill(title);
    await must.getByRole('button', { name: 'Add' }).click();
    await expect(must.getByTestId('item-card').filter({ hasText: title })).toBeVisible();
  }
  // Two tasks under Ranged enemy.
  await must.getByRole('link', { name: 'Ranged enemy', exact: true }).click();
  await page.getByTestId('tasks-code').getByLabel('New Code task').fill('Targeting');
  await page.getByTestId('tasks-code').getByRole('button', { name: 'Add' }).click();
  await page.getByTestId('tasks-assets').getByLabel('New Assets task').fill('Attack animation');
  await page.getByTestId('tasks-assets').getByRole('button', { name: 'Add' }).click();
  await expect(page.getByTestId('tasks-assets').getByTestId('task-row')).toHaveCount(1);
}

test('Director creates a board, activates the next item, hits the limit, renames a column', async ({
  page,
}) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Board project');
  await page.getByRole('link', { name: 'Workboard' }).click();

  await createWorkboard(page, 'Sprint 1');
  await expect(page.getByTestId('board-counts')).toContainText('0/1 items in scope');

  // Section 15 "Director activates a permitted item".
  await activateFromBacklog(page, 'Ranged enemy');
  await expect(page.getByTestId('scope-item')).toHaveCount(1);
  const columns = page.locator('[data-testid^="column-"]');
  await expect(columns.nth(0).getByTestId('item-card')).toContainText('Targeting');
  await expect(columns.nth(1).getByTestId('item-card')).toContainText('Attack animation');
  await expect(page.getByTestId('board-counts')).toContainText('1/1 items in scope');

  // Section 15 "User exceeds the configured scope limit".
  await expect(page.getByTestId('scope')).toContainText('Scope is full');

  // Section 15 "Team renames an intermediate column".
  await page.getByRole('button', { name: 'To Do · Content column actions', exact: true }).click();
  await page.getByRole('button', { name: 'Add column after To Do · Content' }).click();
  await page.getByLabel('New column name').fill('Making');
  await page.getByRole('form', { name: 'Add column' }).getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('region', { name: 'Making' })).toBeVisible();
  await page.getByRole('button', { name: 'Making column actions', exact: true }).click();
  await page.getByRole('button', { name: 'Rename column Making' }).click();
  await page.getByLabel('Column name').fill('In progress');
  await page
    .getByRole('form', { name: 'Rename column Making' })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(page.getByRole('region', { name: 'In progress' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Done' })).toBeVisible();

  const openColumnMenu = page.getByRole('button', { name: 'In progress column actions' });
  const removeColumn = page.getByRole('button', { name: 'Delete column In progress' });
  const deletion = page.getByRole('dialog', { name: /Delete column.*In progress/ });
  await openColumnMenu.click();
  await removeColumn.click();
  await expect(deletion).toContainText('Sprint 1');
  await expect(deletion.locator('.column-neighbor')).toHaveText(['To Do · Content', 'Done']);
  await expect(deletion.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(deletion).toBeHidden();
  await openColumnMenu.click();
  await removeColumn.click();
  await deletion.getByRole('button', { name: 'Delete column', exact: true }).click();
  await expect(page.getByRole('region', { name: 'In progress' })).toHaveCount(0);

  // A click anywhere on a card opens its task in a window over the board, under the task's own
  // address. The close button, Escape, and a click outside the window all lead back to the board.
  const targeting = page.getByTestId('item-card').filter({ hasText: 'Targeting' });
  const task = taskModal(page);
  await targeting.locator('.card-meta').click();
  await expect(task.getByRole('heading', { name: 'Targeting', exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/);
  await expect(page.getByTestId('workboard')).toBeVisible();
  await closeTask(page);
  await expect(page).toHaveURL(/\/board$/);
  await targeting.getByRole('link', { name: 'Targeting' }).click();
  await expect(task).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(task).toHaveCount(0);
  await targeting.locator('.card-bottom').click({ position: { x: 100, y: 4 } });
  await expect(task).toBeVisible();
  await page.mouse.click(8, 300);
  await expect(task).toHaveCount(0);
  await expect(page).toHaveURL(/\/board$/);

  // Unsaved text is not thrown away by closing: the window asks first.
  await targeting.click({ position: { x: 6, y: 6 } });
  await task.getByRole('button', { name: 'Edit task' }).click();
  await task.getByLabel('Description').fill('Half a thought');
  await page.keyboard.press('Escape');
  const unsaved = task.getByRole('group', { name: 'Unsaved changes' });
  await unsaved.getByRole('button', { name: 'Keep editing' }).click();
  await expect(task.getByLabel('Description')).toHaveValue('Half a thought');
  await task.getByRole('button', { name: 'Close task' }).click();
  await unsaved.getByRole('button', { name: 'Discard and close' }).click();
  await expect(task).toHaveCount(0);

  // The controls on a card keep their own clicks.
  await targeting.getByTestId('card-assignee').click();
  await expect(page.getByRole('menu', { name: 'Assign Targeting' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(task).toHaveCount(0);
  await expect(page.getByTestId('workboard')).toBeVisible();

  // The Director can rename the board; the name carries no rules.
  await page.getByRole('button', { name: 'Workboard actions', exact: true }).click();
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.getByLabel('Workboard name').fill('Milestone 1');
  await page
    .getByRole('form', { name: 'Rename Workboard' })
    .getByRole('button', { name: 'Save' })
    .click();
  await expect(page.getByRole('heading', { name: /Milestone 1/ })).toBeVisible();

  // Deleting a task removes it from the board and the item's active breakdown.
  await expect(page.getByRole('button', { name: /Return .* to Breakdown/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Attack animation actions', exact: true }).click();
  await page.getByRole('button', { name: 'Delete Attack animation', exact: true }).click();
  const confirmation = page.getByRole('group', { name: 'Confirm deleting Attack animation' });
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByTestId('item-card').filter({ hasText: 'Attack animation' })).toHaveCount(
    1,
  );
  await page.getByRole('button', { name: 'Attack animation actions', exact: true }).click();
  await page.getByRole('button', { name: 'Delete Attack animation', exact: true }).click();
  await confirmation.getByRole('button', { name: 'Delete task' }).click();
  await expect(page.getByTestId('board-notice')).toContainText(
    '“Attack animation” deleted from “Ranged enemy”.',
  );
  await expect(page.getByTestId('item-card').filter({ hasText: 'Attack animation' })).toHaveCount(
    0,
  );
  await expect(page.getByTestId('board-counts')).toContainText('0/1 tasks done');
  await page.getByTestId('board-notice').getByRole('link', { name: 'View deleted task' }).click();
  await expect(task.getByText('Deleted', { exact: true })).toBeVisible();
  await task.getByRole('link', { name: 'Ranged enemy' }).click();
  await expect(task).toHaveCount(0);
  await expect(page.getByTestId('tasks-assets').getByTestId('task-row')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show 1 deleted task', exact: true }).click();
  await page.getByRole('link', { name: 'Attack animation', exact: true }).click();
  await task.getByRole('button', { name: 'Restore task' }).click();
  await expect(task.getByRole('button', { name: 'Delete task', exact: true })).toBeVisible();
  // The Breakdown under the window shows the task restored as soon as the window closes.
  await closeTask(page);
  await expect(page.getByTestId('tasks-assets').getByTestId('task-row')).toHaveCount(1);
  await page.getByRole('link', { name: 'Workboard', exact: true }).click();
  await expect(page.getByTestId('item-card').filter({ hasText: 'Attack animation' })).toHaveCount(
    1,
  );
  await expect(page.getByTestId('board-counts')).toContainText('0/2 tasks done');
});

test('Developer creates cards: default parent with one item in scope, choice with several', async ({
  page,
}) => {
  // Set up as Director with a limit of 2, then switch to the Developer persona.
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Card project');
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('Workboard scope limit').fill('2');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  const add = page.getByRole('form', { name: 'Add member' });
  await add.getByLabel('Email').fill('developer@gameweld.local');
  await add.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByTestId('member-developer@gameweld.local')).toBeVisible();
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Ranged enemy');
  await expect(page.getByTestId('scope-item')).toHaveCount(1);
  const url = page.url();

  await switchPersona(page, 'developer');
  await page.goto(url);

  await expect(
    page.getByRole('button', { name: /^Delete (Targeting|Attack animation)$/ }),
  ).toHaveCount(0);

  // One item in scope: the parent is preselected.
  const codeColumn = page.locator('[data-testid^="column-"]').nth(0);
  await codeColumn.getByRole('button', { name: 'New Code task' }).click();
  const form = page.getByRole('form', { name: 'New Code task' });
  await expect(form.getByLabel('Parent backlog item')).toHaveValue(/.+/);
  await expect(form.getByText('Only one item in scope. Selected automatically.')).toBeVisible();
  await form.getByLabel('Title').fill('Hit reaction');
  await form.getByRole('button', { name: 'Add to board' }).click();
  await expect(
    codeColumn.getByTestId('item-card').filter({ hasText: 'Hit reaction' }),
  ).toContainText('Ranged enemy');
  // Not a Director: no activation controls on Backlog cards either.
  await page
    .getByRole('navigation', { name: 'Project sections' })
    .getByRole('link', { name: 'Backlog' })
    .click();
  await expect(page.getByRole('button', { name: /to Workboard$/ })).toHaveCount(0);
  await page.getByRole('link', { name: 'Workboard' }).click();

  // Several items in scope: Director activates a second item, then the Developer must choose.
  await switchPersona(page, 'director');
  await page.goto(url);
  await activateFromBacklog(page, 'Flying enemy');
  await expect(page.getByTestId('scope-item')).toHaveCount(2);
  await switchPersona(page, 'developer');
  await page.goto(url);
  await codeColumn.getByRole('button', { name: 'New Code task' }).click();
  const form2 = page.getByRole('form', { name: 'New Code task' });
  await form2.getByLabel('Title').fill('Wing physics');
  await expect(form2.getByRole('button', { name: 'Add to board' })).toBeDisabled();
  await form2.getByLabel('Parent backlog item').selectOption({ label: 'Flying enemy' });
  await form2.getByRole('button', { name: 'Add to board' }).click();
  await expect(
    codeColumn.getByTestId('item-card').filter({ hasText: 'Wing physics' }),
  ).toContainText('Flying enemy');
});

test('dragging a card into Done completes its task and the item becomes Ready for Review', async ({
  page,
}) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Done project');
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Ranged enemy');
  await expect(page.getByTestId('scope-item')).toHaveCount(1);

  const done = page.getByRole('region', { name: 'Done' });
  for (const title of ['Targeting', 'Attack animation']) {
    const card = page.getByTestId('item-card').filter({ hasText: title });
    const from = (await card.boundingBox())!;
    const to = (await done.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + 12);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 10, from.y + 20, { steps: 4 });
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 12 });
    await saveMove(page, () => page.mouse.up());
    await expect(done.getByTestId('item-card').filter({ hasText: title })).toBeVisible();
    // The press that carried the card was a drag, not a click: no task window opens.
    await expect(taskModal(page)).toHaveCount(0);
  }
  await expect(page.getByTestId('board-counts')).toContainText('2/2 tasks done');
  await expect(page.getByTestId('scope-item').first()).toContainText('Ready for Review');
  await page.getByRole('link', { name: 'Backlog' }).click();
  await expect(page.getByTestId('lane-ready_for_review').getByTestId('item-card')).toContainText(
    'Ranged enemy',
  );
});

test('an image dropped on a Workboard card becomes the task cover', async ({ page }) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Task cover project');
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Ranged enemy');

  const card = page.getByTestId('item-card').filter({ hasText: 'Targeting' });
  await expect(card).toBeVisible();
  await expect(card.locator('img.cover')).toHaveCount(0);
  await dropFile(page, card, { name: 'reticle.png', type: 'image/png', base64: TINY_PNG });
  await expectCoverFrame(card);
  // The other task on the board keeps no cover.
  await expect(
    page.getByTestId('item-card').filter({ hasText: 'Attack animation' }).locator('img.cover'),
  ).toHaveCount(0);

  // On the task the image is an attachment marked as the cover, and its editor can clear it.
  await card.getByRole('link', { name: 'Targeting', exact: true }).click();
  const task = taskModal(page);
  await expect(task.getByTestId('attachment')).toContainText('reticle.png');
  await expect(task.getByTestId('attachment')).toContainText('cover');
  await task.getByRole('button', { name: 'Remove cover' }).click();
  await expect(task.getByRole('button', { name: 'Use as cover' })).toBeVisible();
  // The board under the window catches up with it when the window closes.
  await closeTask(page);
  await expect(card).toBeVisible();
  await expect(card.locator('img.cover')).toHaveCount(0);
});

test('every Workboard card shows its assignee, and the avatar picks a new one', async ({
  page,
}) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Assignee project');
  await page.getByRole('link', { name: 'Settings' }).click();
  const add = page.getByRole('form', { name: 'Add member' });
  await add.getByLabel('Email').fill('developer@gameweld.local');
  await add.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByTestId('member-developer@gameweld.local')).toBeVisible();
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Ranged enemy');

  // The card names the assignee even when two people share the same initials.
  const card = page.getByTestId('item-card').filter({ hasText: 'Targeting' });
  const avatar = card.getByTestId('card-assignee');
  await expect(avatar).toHaveAccessibleName('Assignee of Targeting: nobody');
  await expect(avatar).toHaveText('Unassigned');
  // It sits in the card footer, on the category's row, instead of adding a row of its own.
  const [avatarBox, labelBox, titleBox] = [
    await avatar.boundingBox(),
    await card.locator('.category-label').boundingBox(),
    await card.getByRole('link', { name: 'Targeting', exact: true }).boundingBox(),
  ];
  expect(avatarBox!.y).toBeGreaterThan(titleBox!.y + titleBox!.height);
  expect(
    Math.abs(avatarBox!.y + avatarBox!.height / 2 - (labelBox!.y + labelBox!.height / 2)),
  ).toBeLessThan(8);

  // One click lists the members; one more assigns.
  await avatar.click();
  const menu = page.getByRole('menu', { name: 'Assign Targeting' });
  const choices = menu.getByRole('menuitemradio');
  await expect(choices).toHaveCount(3);
  for (const [i, name] of ['Unassigned', 'Dana Director', 'Devin Developer'].entries())
    await expect(choices.nth(i)).toHaveAccessibleName(name);
  await expect(menu.getByRole('menuitemradio', { checked: true })).toHaveAccessibleName(
    'Unassigned',
  );
  const search = page.getByRole('searchbox', { name: 'Search people' });
  await search.fill('no matching person');
  await expect(page.getByText('No matching people')).toBeVisible();
  await expect(choices).toHaveCount(0);
  await page.getByText('Clear search', { exact: true }).click();
  await expect(choices).toHaveCount(3);
  await search.fill('deVIn');
  await expect(choices).toHaveCount(1);
  await menu.getByRole('menuitemradio', { name: 'Devin Developer' }).click();
  await expect(menu).toHaveCount(0);
  await expect(avatar).toHaveAccessibleName('Assignee of Targeting: Devin Developer');
  await expect(avatar.locator('.avatar')).toHaveText('DD');
  await expect(avatar.locator('.assignee-name')).toHaveText('Devin Developer');
  await expect(
    page
      .getByTestId('item-card')
      .filter({ hasText: 'Attack animation' })
      .getByTestId('card-assignee'),
  ).toHaveText('Unassigned');

  // The keyboard works too: the menu opens on the current choice, arrows move, Escape closes.
  await avatar.focus();
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(menu.getByRole('menuitemradio', { name: 'Devin Developer' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(avatar).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await expect(menu.getByRole('menuitemradio', { name: 'Dana Director' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(avatar).toHaveAccessibleName('Assignee of Targeting: Dana Director');
  await expect(avatar.locator('.assignee-name')).toHaveText('Dana Director');

  // A click outside dismisses without a change, and picking Unassigned clears the card.
  await avatar.click();
  await page.getByRole('heading', { name: 'Sprint 1' }).click();
  await expect(menu).toHaveCount(0);
  await avatar.click();
  await menu.getByRole('menuitemradio', { name: 'Unassigned' }).click();
  await expect(avatar).toHaveAccessibleName('Assignee of Targeting: nobody');

  // The task's window assigns the moment a person is picked, and keeps unsaved text.
  await card.getByRole('link', { name: 'Targeting', exact: true }).click();
  const task = taskModal(page);
  await task.getByRole('button', { name: 'Edit task' }).click();
  await task.getByLabel('Description').fill('Lead the target by its speed.');
  await task.getByTestId('task-assignee').click();
  await task.getByRole('menuitemradio', { name: 'Dana Director' }).click();
  await expect(task.getByRole('status')).toHaveText('Assigned to Dana Director.');
  await expect(task.getByLabel('Description')).toHaveValue('Lead the target by its speed.');
  await expect(task.getByRole('button', { name: 'Save' })).toBeEnabled();
  // Assignment reached the server. The description returns only as a local draft.
  await page.reload();
  await expect(task.getByTestId('task-assignee').locator('.assignee-name')).toHaveText(
    'Dana Director',
  );
  await expect(page.getByTestId('workboard')).toBeVisible();
  await expect(task.getByTestId('draft-status')).toContainText('Draft restored');
  await expect(task.getByLabel('Description')).toHaveValue('Lead the target by its speed.');
  await task.getByRole('button', { name: 'Cancel', exact: true }).click();
  await task.getByRole('button', { name: 'Edit task' }).click();
  await expect(task.getByLabel('Description')).toHaveValue('');
  await closeTask(page);
  await expect(avatar).toHaveAccessibleName('Assignee of Targeting: Dana Director');

  // The task's address opened on its own shows the window over the board the task is on.
  await card.getByRole('link', { name: 'Targeting', exact: true }).click();
  await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]+$/);
  const address = page.url();
  await closeTask(page);
  const fresh = await page.context().newPage();
  await fresh.goto(address);
  await expect(taskModal(fresh).getByRole('heading', { name: 'Targeting' })).toBeVisible();
  await expect(fresh.getByTestId('workboard')).toBeVisible();
  await closeTask(fresh);
  await expect(fresh).toHaveURL(/\/board$/);
  await fresh.close();
});

test('a card moves across the board by keyboard, skipping columns it cannot enter', async ({
  page,
}) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Keyboard board');
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Ranged enemy');
  const code = page.getByRole('region', { name: 'To Do · Code' });
  const done = page.getByRole('region', { name: 'Done' });
  await expect(code.getByTestId('item-card')).toHaveText([/Targeting/]);

  // One Right passes the Assets and Content To Do columns, which only take their own tasks,
  // and reaches Done even while it is collapsed.
  await done.getByRole('button', { name: 'Collapse Done' }).click();
  await code.getByTestId('item-card').filter({ hasText: 'Targeting' }).focus();
  await moveByKeyboard(page, 'ArrowRight', 'Space');
  await expect(done.getByRole('button', { name: 'Expand Done, 1 card' })).toBeVisible();
  await expect(code.getByTestId('item-card')).toHaveCount(0);
  await done.getByRole('button', { name: 'Expand Done, 1 card' }).click();
  await expect(done.getByTestId('item-card')).toHaveText([/Targeting/]);

  // And one Left brings it back to its own To Do column.
  await done.getByTestId('item-card').filter({ hasText: 'Targeting' }).focus();
  await moveByKeyboard(page, 'ArrowLeft', 'Space');
  await expect(code.getByTestId('item-card')).toHaveText([/Targeting/]);
  await page.reload();
  await expect(
    page.getByRole('region', { name: 'To Do · Code' }).getByTestId('item-card'),
  ).toHaveText([/Targeting/]);
});

test('the scope sits behind the pill that counts it, with each item’s state and the way out', async ({
  page,
}) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Scope project');
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');

  // Nothing about the scope stands above the columns; the pill opens it.
  const pill = page.getByRole('button', { name: /items in scope/ });
  const scope = page.getByTestId('scope');
  await expect(scope).toBeHidden();
  await pill.click();
  await expect(scope.getByText('Next in priority')).toBeVisible();
  await expect(scope.getByText('Ranged enemy')).toBeVisible();
  await expect(scope).toContainText('No items in scope');
  await page.keyboard.press('Escape');
  await expect(scope).toBeHidden();

  await activateFromBacklog(page, 'Ranged enemy');
  await expect(pill).toHaveText(/1\/1 items in scope/);
  await pill.click();
  const item = scope.getByTestId('scope-item');
  await expect(item).toContainText('Ranged enemy');
  await expect(item).toContainText('Open');
  await expect(item.getByTitle('Must Have')).toHaveText('M');
  await expect(item).toContainText('0/2 tasks');
  await expect(scope).toContainText('Scope is full');

  // Removing asks what becomes of the item's cards; kept, they turn into out-of-scope work.
  await item.getByRole('button', { name: 'Remove Ranged enemy from scope' }).click();
  const dialog = page.getByRole('dialog', { name: 'Remove Ranged enemy from scope' });
  const confirm = dialog.getByRole('button', { name: 'Remove from scope', exact: true });
  await expect(confirm).toBeDisabled();
  await expect(dialog.locator('.scope-new')).toHaveText('0/1');
  await expect(dialog.locator('.scope-qty')).toHaveText('2');
  await dialog.getByRole('radio', { name: 'Return to Breakdown' }).check();
  await expect(confirm).toBeEnabled();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await pill.click();
  await item.getByRole('button', { name: 'Remove Ranged enemy from scope' }).click();
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('radio', { name: 'Keep on the Workboard' }).check();
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(pill).toHaveText(/0\/1 items in scope/);
  await pill.click();
  await expect(scope.getByTestId('scope-item')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('item-card').filter({ hasText: 'Targeting' })).toContainText(
    'Out of scope',
  );
  await expect(page.getByTestId('board-counts')).toContainText('2 out-of-scope tasks');
});

test('a column is renamed by clicking its name', async ({ page }) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Column rename project');
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');

  const done = page.getByRole('region', { name: 'Done', exact: true });
  await done.getByRole('button', { name: 'Done', exact: true }).click();
  const field = page.getByRole('form', { name: 'Rename Done' }).getByLabel('Column name');
  await expect(field).toBeFocused();
  // Escape leaves the name as it was.
  await field.fill('Finished');
  await field.press('Escape');
  await expect(done).toBeVisible();

  await done.getByRole('button', { name: 'Done', exact: true }).click();
  await field.fill('Shipped');
  await field.press('Enter');
  await expect(page.getByRole('region', { name: 'Shipped', exact: true })).toBeVisible();
  // The name carries no rules: it is still the column that completes tasks.
  await expect(page.getByRole('region', { name: 'Shipped', exact: true })).toHaveClass(/kind-done/);
});

test('an archived Workboard can be opened and looked at, and nothing on it changes', async ({
  page,
}) => {
  await signIn(page, 'director');
  await createProjectWithItems(page, 'Archive project');
  await page.getByRole('link', { name: 'Workboard' }).click();
  await createWorkboard(page, 'Sprint 1');
  await activateFromBacklog(page, 'Ranged enemy');
  // Finish one task, so the archived board has something in Done and something returned.
  await page
    .getByTestId('item-card')
    .filter({ hasText: 'Targeting' })
    .click({ position: { x: 6, y: 6 } });
  await taskModal(page).getByRole('button', { name: 'Mark complete' }).click();
  await expect(taskModal(page).getByRole('button', { name: 'Reopen task' })).toBeVisible();
  await closeTask(page);
  await expect(page.getByRole('region', { name: 'Done' }).getByTestId('item-card')).toHaveText([
    /Targeting/,
  ]);

  await page.getByRole('button', { name: 'Workboard actions', exact: true }).click();
  await page.getByRole('button', { name: 'Archive Workboard' }).click();
  const confirmation = page.getByRole('dialog', { name: /Archive Workboard.*Sprint 1/ });
  await expect(confirmation).toContainText('1 of 2');
  await expect(confirmation).toContainText('Unfinished tasks');
  await expect(confirmation).not.toContainText('Pending requests');
  await expect(confirmation.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(confirmation).toBeHidden();
  await page.getByRole('button', { name: 'Workboard actions', exact: true }).click();
  await page.getByRole('button', { name: 'Archive Workboard' }).click();
  await confirmation.getByRole('button', { name: 'Return tasks and archive' }).click();
  // Under the active board's address there is no board now; the archived one is a link.
  await expect(page.getByRole('heading', { name: 'New Workboard' })).toBeVisible();
  await page
    .getByRole('region', { name: 'Archived Workboards' })
    .getByRole('link', { name: 'Sprint 1' })
    .click();
  await expect(page).toHaveURL(/\/board\/[0-9a-f-]+$/);

  // It shows the cards as they stood: the finished task in Done, the returned one gone.
  await expect(page.getByTestId('archived-notice')).toContainText('Read-only');
  await expect(page.getByRole('heading', { name: 'Sprint 1' })).toBeVisible();
  const cards = page.getByTestId('workboard').getByTestId('item-card');
  await expect(cards).toHaveText([/Targeting/]);
  // Nothing on it can be changed: no renaming, no actions, no new cards, no dragging.
  await expect(page.getByRole('button', { name: 'Workboard actions', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Sprint 1/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /New .* task/ })).toHaveCount(0);
  await expect(cards.first()).not.toHaveClass(/draggable/);
  await expect(
    page.getByRole('region', { name: 'Done' }).getByRole('button', { name: 'Done', exact: true }),
  ).toHaveCount(0);
  // A card still opens its task.
  await cards.first().click({ position: { x: 6, y: 6 } });
  await expect(taskModal(page).getByRole('heading', { name: 'Targeting' })).toBeVisible();
  await closeTask(page);
  await expect(page).toHaveURL(/\/board\/[0-9a-f-]+$/);

  // A new board does not take the old one away; it is listed under it.
  await page
    .getByTestId('archived-notice')
    .getByRole('link', { name: 'Back to Workboard' })
    .click();
  await createWorkboard(page, 'Sprint 2');
  await expect(
    page
      .getByRole('region', { name: 'Archived Workboards' })
      .getByRole('link', { name: 'Sprint 1' }),
  ).toBeVisible();
});
