import { expect, test, type Page } from '@playwright/test';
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
  await expectScrollableTable(page.getByTestId('members-table'));
});

test('the Trello file picker and category shrink to the available form width', async ({ page }) => {
  const project = await demoProject(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(project + '/settings');
  const form = page.getByRole('form', { name: 'Import from Trello' });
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

test('moving a task with long destination names does not widen the dialog', async ({ page }) => {
  const path = await createTask(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(path);
  const dialog = taskModal(page);
  const target = dialog.getByLabel('Move to another backlog item');
  await expect(target.locator('option')).toHaveCount(2);
  await target.selectOption({ index: 1 });
  await target.focus();
  expect(
    await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollLeft === 0),
  ).toBe(true);
  expect(await target.evaluate((el) => el.getBoundingClientRect().right)).toBeLessThanOrEqual(320);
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
  await expect(page.getByTestId('scope').getByRole('button', { name: 'Cancel' })).toBeVisible();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('scope')).toBeHidden();
  await expect.poll(() => header.boundingBox()).toEqual(initial);
  await pill.click();
  await expect(remove).toBeVisible();
});
