import { expect, test, type Page } from '@playwright/test';
import { openLivePage, pauseDownload, signIn, taskModal } from './helpers.ts';

async function setup(page: Page) {
  await signIn(page, 'director');
  async function post(url: string, data: object) {
    const result = await page.request.post('/api' + url, { data });
    expect(result.ok()).toBe(true);
    return result.json();
  }
  const project = '/projects/' + (await post('/projects', { name: 'Project edits' })).id;
  const item = await post(project + '/backlog', { title: 'Flight', category: 'must' });
  const task = await post(project + '/backlog/' + item.id + '/tasks', {
    title: 'Controls',
    category: 'code',
  });
  const breakdown = project + '/breakdown/' + item.id;
  const itemApi = '/api' + project + '/backlog/' + item.id;
  const taskApi = '/api' + project + '/tasks/' + task.id;
  async function update(url: string, patch: object) {
    const { version } = await (await page.request.get(url)).json();
    const response = await page.request.patch(url, { data: { ...patch, version } });
    expect(response.ok()).toBe(true);
  }
  return { project, breakdown, itemApi, taskApi, post, update, item };
}

test('item draft survives a task overlay and cancelled navigation; discard allows leaving', async ({
  page,
}) => {
  const { project, breakdown, post } = await setup(page);
  const other = await post(project + '/backlog', { title: 'Landing', category: 'must' });
  await page.goto(breakdown);
  await page.getByRole('button', { name: 'Edit item' }).click();
  const field = page.getByLabel('Title', { exact: true });
  await field.fill('Unsaved flight');
  await page.getByRole('link', { name: 'Controls', exact: true }).click();
  await taskModal(page).getByRole('button', { name: 'Close task' }).click();
  await expect(field).toHaveValue('Unsaved flight');
  const target = page.locator('a[href="' + project + '/breakdown/' + other.id + '"]');
  const messages: string[] = [];
  page.on('dialog', async (dialog) => {
    messages.push(dialog.message());
    if (messages.length === 1) await dialog.dismiss();
    else await dialog.accept();
  });
  await target.click();
  await expect.poll(() => messages.length).toBe(1);
  await expect(field).toHaveValue('Unsaved flight');
  await target.click();
  await expect(page.getByRole('heading', { name: 'Landing', exact: true })).toBeVisible();
  expect(messages).toEqual(Array(2).fill('Discard unsaved changes and leave this page?'));
});

test('settings guard covers browser Back and reload, and releases after saving', async ({
  page,
}) => {
  const { project } = await setup(page);
  await page.goto(project + '/backlog');
  await page.getByRole('link', { name: 'Project settings' }).click();
  const field = page.getByLabel('Name', { exact: true });
  await field.fill('Keep this name');
  const unloadBlocked = () =>
    page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })));
  expect(await unloadBlocked()).toBe(true);
  const prompt = page.waitForEvent('dialog');
  await page.evaluate(() => history.back());
  const dialog = await prompt;
  expect(dialog.type()).toBe('confirm');
  await dialog.dismiss();
  await expect(page).toHaveURL(project + '/settings');
  await expect(field).toHaveValue('Keep this name');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByText('Settings saved.')).toBeVisible();
  expect(await unloadBlocked()).toBe(false);
  await page.getByRole('link', { name: 'Backlog', exact: true }).click();
  await expect(page).toHaveURL(project + '/backlog');
});

for (const kind of ['item', 'task'] as const) {
  test('a late live response cannot roll back the ' + kind, async ({ page }) => {
    const { breakdown, itemApi, taskApi, update } = await setup(page);
    await openLivePage(page, breakdown);
    await expect(page.getByRole('heading', { name: 'Flight', exact: true })).toBeVisible();
    if (kind === 'task') {
      await page.getByRole('link', { name: 'Controls', exact: true }).click();
      await expect(
        taskModal(page).getByRole('heading', { name: 'Controls', exact: true }),
      ).toBeVisible();
    }
    const url = kind === 'task' ? taskApi : itemApi;
    const paths = kind === 'task' ? [url] : [url, url.slice(0, url.lastIndexOf('/'))];
    const gate = pauseDownload();
    const delayed = paths.map((path) => {
      const started = pauseDownload();
      return {
        path,
        started,
        finished: page.waitForResponse(
          (r) => r.url().endsWith(path) && r.headers()['x-delayed'] === 'yes',
        ),
      };
    });
    for (const { path, started } of delayed) {
      await page.route(
        '**' + path,
        async (route) => {
          const old = await route.fetch();
          started.resume();
          await gate.pending;
          await route.fulfill({ response: old, headers: { ...old.headers(), 'x-delayed': 'yes' } });
        },
        { times: 1 },
      );
    }
    const heading = page.getByRole('heading', { name: 'Latest revision', exact: true });
    const nav = page.locator('.item-nav-title.active, a.active .item-nav-title');
    try {
      await update(url, { title: 'Intermediate revision' });
      await Promise.all(delayed.map((d) => d.started.pending));
      await update(url, { title: 'Latest revision' });
      await expect(heading).toBeVisible();
      if (kind === 'item') await expect(nav).toHaveText('Latest revision');
    } finally {
      gate.resume();
    }
    for (const d of delayed) await (await d.finished).finished();
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    );
    await expect(heading).toBeVisible();
    if (kind === 'item') await expect(nav).toHaveText('Latest revision');
  });
}

test.describe('viewer calendar across local midnight', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });
  for (const view of ['board', 'overview'] as const) {
    test(
      view + ' updates without navigation even when UTC is already tomorrow',
      async ({ page }) => {
        const { project, post, item, update, taskApi } = await setup(page);
        const board = await post(project + '/boards', { name: 'Beta' });
        const path = project + '/boards/' + board.id;
        await post(path + '/scope', { itemId: item.id });
        await update(taskApi, { dueDate: '2026-03-07' });
        const changed = await page.request.patch('/api' + path, {
          data: { version: board.version, endsOn: '2026-03-07' },
        });
        expect(changed.ok()).toBe(true);
        await page.clock.install({ time: new Date('2026-03-08T07:58:00Z') });
        await page.goto(project + '/' + view);
        const count = page.locator('.stat').filter({ hasText: 'Overdue' }).locator('.stat-value');
        const badge = page.locator('.due-date');
        const end = page.getByTestId('board-end');
        if (view === 'board') {
          await expect(badge).toHaveClass(/soon/);
          await expect(end).toContainText('today');
        } else await expect(count).toHaveText('0');
        await page.clock.fastForward(120_000);
        if (view === 'board') {
          await expect(badge).toHaveClass(/overdue/);
          await expect(end).toContainText('1 day ago');
        } else await expect(count).toHaveText('1');
      },
    );
  }
});
