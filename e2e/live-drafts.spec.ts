import { expect, test } from '@playwright/test';
import { openLivePage, signIn, taskModal } from './helpers.ts';

test('live refresh keeps an unsaved draft of the same field', async ({ browser }) => {
  const ctx1 = await browser.newContext(),
    ctx2 = await browser.newContext();
  try {
    const first = await ctx1.newPage(),
      second = await ctx2.newPage();
    await signIn(first, 'developer');
    await signIn(second, 'director');
    const post = async (path: string, data: object) => {
      const result = await second.request.post('/api' + path, { data });
      expect(result.ok()).toBe(true);
      return result.json();
    };
    const project = '/projects/' + (await post('/projects', { name: 'Draft test' })).id;
    await post(project + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
    const item = await post(project + '/backlog', { title: 'Flight', category: 'must' });
    const task = await post(project + '/backlog/' + item.id + '/tasks', {
      title: 'Flight controls',
      category: 'code',
    });
    for (const page of [first, second]) {
      await openLivePage(page, project + '/tasks/' + task.id);
      await taskModal(page).getByRole('button', { name: 'Edit task' }).click();
    }
    const local = taskModal(first).getByLabel('Title', { exact: true });
    await local.fill('Local unsaved draft');
    await taskModal(second)
      .getByLabel('Title', { exact: true })
      .fill('Remote change from other user');
    await taskModal(second).getByLabel('Description').fill('Review new flight model');
    await taskModal(second).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(taskModal(second).getByText('Saved.')).toBeVisible();
    // A field with no local edits confirms the live update has arrived.
    await expect(taskModal(first).getByLabel('Description')).toHaveValue('Review new flight model');
    await expect(local).toHaveValue('Local unsaved draft');
    const dialog = taskModal(first);
    const save = dialog.getByRole('button', { name: 'Save', exact: true });
    await expect(dialog.getByRole('alert')).toContainText('Remote change from other user');
    await expect(save).toBeDisabled();
    await dialog.getByRole('button', { name: 'Keep my draft' }).click();
    const sent = first.waitForRequest(
      (req) => req.method() === 'PATCH' && req.url().endsWith('/tasks/' + task.id),
    );
    await save.click();
    expect((await sent).postDataJSON()).toEqual({
      title: 'Local unsaved draft',
      version: expect.any(Number),
    });
    await expect(dialog.getByText('Saved.')).toBeVisible();
    const stored = await first.request.get('/api' + project + '/tasks/' + task.id);
    expect(await stored.json()).toMatchObject({
      title: 'Local unsaved draft',
      description: 'Review new flight model',
    });
  } finally {
    await ctx1.close();
    await ctx2.close();
  }
});
test('item edit keeps both fields through a 409 and can take just the saved title', async ({
  page,
}) => {
  // Without a live stream the first indication of a concurrent edit is PATCH itself.
  await page.route('**/api/events', (route) => route.abort());
  await signIn(page, 'director');
  const project = await (
    await page.request.post('/api/projects', { data: { name: 'Offline drafts' } })
  ).json();
  const base = '/projects/' + project.id;
  const item = await (
    await page.request.post('/api' + base + '/backlog', {
      data: { title: 'Launch', category: 'must' },
    })
  ).json();
  const url = '/api' + base + '/backlog/' + item.id;
  await page.goto(base + '/breakdown/' + item.id);
  await page.getByRole('button', { name: 'Edit item' }).click();
  const title = page.getByLabel('Title', { exact: true });
  const description = page.getByLabel('Description');
  await title.fill('Mine');
  await description.fill('Keep this note');
  expect(
    (await page.request.patch(url, { data: { version: item.version, title: 'Theirs' } })).ok(),
  ).toBe(true);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  const stale = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.url().endsWith(url),
  );
  await save.click();
  expect((await stale).status()).toBe(409);
  await expect(page.getByText('Title changed while you were editing.')).toBeVisible();
  await expect(title).toHaveValue('Mine');
  await expect(save).toBeDisabled();
  await page.getByRole('button', { name: 'Use saved version' }).click();
  await expect(title).toHaveValue('Theirs');
  await expect(description).toHaveValue('Keep this note');
  await save.click();
  await expect(page.getByText('Saved.')).toBeVisible();
  expect(await (await page.request.get(url)).json()).toMatchObject({
    title: 'Theirs',
    description: 'Keep this note',
  });
});

test('settings preserve a draft and require a new choice after each competing edit', async ({
  page,
}) => {
  await signIn(page, 'director');
  const project = await (
    await page.request.post('/api/projects', { data: { name: 'Settings drafts' } })
  ).json();
  const base = '/projects/' + project.id;
  await page.goto(base + '/settings');
  const name = page.getByLabel('Name', { exact: true });
  await name.fill('My new name');
  const save = page.getByRole('button', { name: 'Save settings' });
  let version = project.version;
  for (const other of ['Second name', 'Third name']) {
    const reply = await page.request.patch('/api' + base, { data: { name: other, version } });
    expect(reply.ok()).toBe(true);
    version = (await reply.json()).version;
    await expect(page.getByRole('alert')).toContainText(other);
    await expect(name).toHaveValue('My new name');
    await expect(save).toBeDisabled();
    await page.getByRole('button', { name: 'Keep my draft' }).click();
    await expect(save).toBeEnabled();
  }
  await save.click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  await expect(name).toHaveValue('My new name');
});
