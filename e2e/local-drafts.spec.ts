import { test, expect, type Page } from '@playwright/test';
import { signIn, openLivePage, switchPersona, taskModal } from './helpers.ts';

async function setup(page: Page) {
  await signIn(page, 'director');
  const create = async (path: string, data: object) => {
    const res = await page.request.post('/api' + path, { data });
    expect(res.ok()).toBe(true);
    return res.json();
  };
  const project = '/projects/' + (await create('/projects', { name: 'Drafts' })).id;
  const item = await create(project + '/backlog', { title: 'Flight', category: 'must' });
  const task = await create(project + '/backlog/' + item.id + '/tasks', {
    title: 'Controls',
    category: 'code',
  });
  return {
    project,
    item,
    task,
    create,
    breakdown: project + '/breakdown/' + item.id,
    taskPath: project + '/tasks/' + task.id,
  };
}

test('task and comment drafts survive closing, preserve conflicts and disappear on discard', async ({
  page,
}) => {
  const { taskPath, task } = await setup(page);
  await page.goto(taskPath);
  const modal = taskModal(page);
  await modal.getByRole('button', { name: 'Edit task' }).click();
  const title = modal.getByLabel('Title', { exact: true });
  const comment = modal.getByRole('form', { name: 'Add comment' }).getByLabel('Comment');
  await title.fill('Local changes');
  await comment.fill('Feedback to send later');
  await expect(modal.getByTestId('draft-status')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await modal.getByRole('button', { name: 'Keep draft and close' }).click();
  await expect(modal).toHaveCount(0);
  const remote = await page.request.patch('/api' + taskPath, {
    data: { title: 'Remote changes', version: task.version },
  });
  expect(remote.ok()).toBe(true);
  await page.goto(taskPath);
  await expect(title).toHaveValue('Local changes');
  await expect(comment).toHaveValue('Feedback to send later');
  await expect(modal.getByRole('alert')).toContainText('Remote changes');
  await expect(modal.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  await modal.getByRole('button', { name: 'Close task' }).click();
  await modal.getByRole('button', { name: 'Discard and close' }).click();
  await expect(modal).toHaveCount(0);
  await page.goto(taskPath);
  await expect(modal.getByRole('heading', { name: 'Remote changes', exact: true })).toBeVisible();
  await expect(comment).toHaveValue('');
  await expect(modal.getByTestId('draft-status')).toHaveCount(0);
});

test('project settings and item drafts survive reload, save and cancel clear them', async ({
  page,
}) => {
  const { project, breakdown } = await setup(page);
  page.on('dialog', (dialog) => dialog.accept());
  await page.goto(project + '/settings');
  const field = page.getByLabel('Name', { exact: true });
  await field.fill('Renamed project');
  await expect(page.getByTestId('draft-status')).toContainText('Draft saved');
  await page.reload();
  await expect(field).toHaveValue('Renamed project');
  await expect(page.getByTestId('draft-status')).toContainText('restored');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await expect(page.getByTestId('draft-status')).toHaveCount(0);
  await page.reload();
  await expect(field).toHaveValue('Renamed project');
  await expect(page.getByTestId('draft-status')).toHaveCount(0);
  await page.goto(breakdown);
  await page.getByRole('button', { name: 'Edit item' }).click();
  await page.getByLabel('Description').fill('Review landing');
  await expect(page.getByTestId('draft-status')).toContainText('Draft saved');
  await page.reload();
  await expect(page.getByLabel('Description')).toHaveValue('Review landing');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Edit item' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit item' })).toBeVisible();
  await expect(page.getByTestId('draft-status')).toHaveCount(0);
});

test('drafts stay scoped to the viewer and the record, including comment edits', async ({
  page,
}) => {
  const { taskPath, create, project } = await setup(page);
  await create(project + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
  await create(taskPath + '/comments', { body: 'Original' });
  await page.goto(taskPath);
  const modal = taskModal(page);
  await modal.getByRole('button', { name: 'Edit comment' }).click();
  const edit = modal.getByLabel('Comment text');
  await edit.fill('Edited locally');
  await expect(modal.getByTestId('draft-status')).toContainText('Draft saved');
  await page.goto('/');
  await switchPersona(page, 'developer');
  await page.goto(taskPath);
  await expect(modal.getByTestId('comments')).toContainText('Original');
  await expect(modal.getByTestId('draft-status')).toHaveCount(0);
  await page.goto('/');
  await switchPersona(page, 'director');
  await page.goto(taskPath);
  await expect(edit).toHaveValue('Edited locally');
  await modal
    .getByRole('form', { name: 'Edit comment' })
    .getByRole('button', { name: 'Save' })
    .click();
  // The editor already contains the new text. Wait for save and refresh to close it.
  await expect(edit).toHaveCount(0);
  await expect(modal.getByTestId('comments')).toContainText('Edited locally');
  await page.reload();
  await expect(modal.getByTestId('comments')).toContainText('Edited locally');
  await expect(edit).toHaveCount(0);
});

test('failed quick add survives reload, retry clears only the submitted lane', async ({ page }) => {
  const { project } = await setup(page);
  await page.goto(project + '/backlog');
  const must = page.getByLabel('New item in Must Have');
  const could = page.getByLabel('New item in Could Have');
  await must.fill('New flight');
  await could.fill('Art');
  await page.route('**/api' + project + '/backlog', (route) => route.abort(), { times: 1 });
  await must.press('Enter');
  await expect(page.getByTestId('backlog').locator('.error').first()).toBeVisible();
  await page.reload();
  await expect(must).toHaveValue('New flight');
  await must.press('Enter');
  await expect(page.getByRole('link', { name: 'New flight', exact: true })).toBeVisible();
  // Live updates can show the new card before the submitting form clears its draft.
  await expect(must).toHaveValue('');
  await page.reload();
  await expect(must).toHaveValue('');
  await expect(could).toHaveValue('Art');
});

test('unavailable storage warns without blocking normal editing or server saves', async ({
  page,
}) => {
  const { taskPath } = await setup(page);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('Storage blocked');
      },
    });
  });
  await page.goto(taskPath);
  const modal = taskModal(page);
  const form = modal.getByRole('form', { name: 'Add comment' });
  await form.getByLabel('Comment').fill('Still works');
  await expect(modal.getByTestId('draft-status')).toContainText('not saved');
  await page.keyboard.press('Escape');
  await expect(modal.getByRole('button', { name: 'Keep draft and close' })).toHaveCount(0);
  await modal.getByRole('button', { name: 'Keep editing' }).click();
  await form.getByRole('button', { name: 'Add comment' }).click();
  await expect(modal.getByTestId('comments')).toContainText('Still works');
});

test('live indicator warns offline and refreshes the page without losing a draft', async ({
  page,
}) => {
  const { project, item } = await setup(page);
  await openLivePage(page, project + '/backlog');
  const status = page.locator('#live-status');
  const input = page.getByLabel('New item in Must Have');
  await expect(status).toHaveAttribute('data-connection', 'connected');
  await page.locator('.app-version').focus();
  await expect(status).toHaveText('Live updates connected');
  await input.focus();
  await page.context().setOffline(true);
  try {
    await expect(status).toHaveAttribute('data-connection', 'offline');
    await expect(status).toBeVisible();
    await input.fill('Offline draft');
  } finally {
    await page.context().setOffline(false);
  }
  await expect(status).toHaveAttribute('data-connection', 'connected');
  const remote = await page.request.patch('/api' + project + '/backlog/' + item.id, {
    data: { title: 'Updated', version: item.version },
  });
  expect(remote.ok()).toBe(true);
  await expect(page.getByRole('link', { name: 'Updated', exact: true })).toBeVisible();
  await expect(input).toHaveValue('Offline draft');
});

test('new project draft returns after reload; Cancel removes it', async ({ page }) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'New project' }).click();
  const field = page.getByLabel('Project name', { exact: true });
  await field.fill('Prototype');
  await page.getByLabel('Description').fill('First level');
  await expect(page.getByTestId('draft-status')).toContainText('Draft saved');
  await page.reload();
  await expect(field).toHaveValue('Prototype');
  await expect(page.getByLabel('Description')).toHaveValue('First level');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('link', { name: 'New project' }).click();
  await expect(field).toHaveValue('');
});

test('Breakdown quick entry and Workboard drafts retain the correct parent', async ({ page }) => {
  const { project, item, create, breakdown } = await setup(page);
  await page.goto(breakdown);
  const quick = page.getByTestId('tasks-code').getByLabel('New Code task');
  await quick.fill('Quick entry');
  await page.reload();
  await expect(quick).toHaveValue('Quick entry');
  const second = await create(project + '/backlog', { title: 'Landing', category: 'must' });
  const board = await create(project + '/boards', { name: 'Beta' });
  for (const itemId of [item.id, second.id])
    await create(project + '/boards/' + board.id + '/scope', { itemId });
  await page.goto(project + '/board');
  await page.getByRole('button', { name: 'New Code task' }).click();
  const form = page.getByRole('form', { name: 'New Code task' });
  await form.getByLabel('Parent backlog item').selectOption(second.id);
  await form.getByLabel('Title').fill('Touchdown');
  await expect(form.getByTestId('draft-status')).toContainText('Draft saved');
  await page.reload();
  await expect(form.getByLabel('Title')).toHaveValue('Touchdown');
  await expect(form.getByLabel('Parent backlog item')).toHaveValue(second.id);
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(form).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'New Code task' })).toBeVisible();
});
