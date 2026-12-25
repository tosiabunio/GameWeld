import { expect, test, type Page } from '@playwright/test';
import { openLivePage, pauseDownload, signIn, taskModal } from './helpers.ts';

async function openTask(page: Page) {
  await signIn(page, 'director');
  async function create(path: string, data: object) {
    const response = await page.request.post('/api' + path, { data });
    expect(response.ok()).toBe(true);
    return response.json();
  }
  const project = '/projects/' + (await create('/projects', { name: 'Editing tasks' })).id;
  const item = await create(project + '/backlog', { title: 'Flight', category: 'must' });
  const task = await create(project + '/backlog/' + item.id + '/tasks', {
    title: 'Controls',
    category: 'code',
  });
  const path = project + '/tasks/' + task.id;
  await openLivePage(page, path);
  const modal = taskModal(page);
  const form = modal.getByRole('form', { name: 'Add comment' });
  const draft = form.getByLabel('Comment');
  await expect(draft).toBeVisible();
  return {
    modal,
    form,
    draft,
    submit: form.getByRole('button', { name: 'Add comment' }),
    url: '/api' + path,
  };
}

test('closing a task protects new and edited comments until explicitly discarded', async ({
  page,
}) => {
  const { modal, draft, submit } = await openTask(page);
  await draft.fill('Keep this comment');
  await page.keyboard.press('Escape');
  const prompt = modal.getByRole('group', { name: 'Unsaved changes' });
  await expect(prompt).toBeVisible();
  await page.keyboard.press('Escape');
  await prompt.getByRole('button', { name: 'Keep editing' }).click();
  await expect(draft).toHaveValue('Keep this comment');
  await submit.click();
  await expect(modal.getByTestId('comments')).toContainText('Keep this comment');
  await modal.getByRole('button', { name: 'Edit comment' }).click();
  await modal.getByLabel('Comment text').fill('Revised');
  await modal.getByRole('button', { name: 'Close task' }).click();
  await prompt.getByRole('button', { name: 'Discard and close' }).click();
  await expect(modal).toHaveCount(0);
});

test('one POST per pending comment, preserving later typing and failed drafts', async ({
  page,
}) => {
  const { modal, form, draft, submit, url } = await openTask(page);
  const gate = pauseDownload();
  let posts = 0;
  await page.route('**' + url + '/comments', async (route) => {
    posts++;
    await gate.pending;
    await route.continue();
  });
  await draft.fill('First');
  try {
    await submit.click();
    await expect(submit).toBeDisabled();
    await form.evaluate((el) => (el as HTMLFormElement).requestSubmit());
    await draft.fill('Next');
  } finally {
    gate.resume();
  }
  await expect(modal.getByTestId('comments')).toContainText('First');
  await expect(submit).toBeEnabled();
  expect(posts).toBe(1);
  await expect(draft).toHaveValue('Next');
  await page.route('**' + url + '/comments', (route) => route.abort(), { times: 1 });
  await submit.click();
  await expect(modal.getByTestId('comments-block').getByRole('alert')).toBeVisible();
  await expect(draft).toHaveValue('Next');
  await submit.click();
  await expect(modal.getByTestId('comments')).toContainText('Next');
  await expect(draft).toHaveValue('');
  await modal.getByRole('button', { name: 'Close task' }).click();
  await expect(modal).toHaveCount(0);
});

test('live refresh cannot rebase a pending date edit onto another writer’s version', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-03-01T10:00:00Z') });
  const { modal, url } = await openTask(page);
  const date = modal.getByLabel('Due date');
  const original = await (await page.request.get(url)).json();
  const gate = pauseDownload();
  const started = pauseDownload();
  // Hold the live refresh until a local edit is pending. The server already
  // has a new version, but the form is still showing the original.
  await page.route('**' + url, async (route) => {
    if (route.request().method() === 'GET') {
      started.resume();
      await gate.pending;
    }
    await route.continue();
  });
  try {
    const remote = await page.request.patch(url, {
      data: { version: original.version, dueDate: '2026-03-12' },
    });
    expect(remote.ok()).toBe(true);
    await started.pending;
    await page.clock.pauseAt(new Date('2026-03-01T10:01:00Z'));
    await date.fill('2026-03-10');
  } finally {
    gate.resume();
  }
  await expect(date).toHaveValue('2026-03-12');
  const response = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().endsWith(url),
  );
  await page.clock.runFor(501);
  const saved = await response;
  expect(saved.request().postDataJSON().version).toBe(original.version);
  expect(saved.status()).toBe(409);
  await expect(modal.getByRole('alert')).toBeVisible();
  await expect(date).toHaveValue('2026-03-12');
  expect((await (await page.request.get(url)).json()).dueDate).toBe('2026-03-12');
});
