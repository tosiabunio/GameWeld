import { expect, test } from '@playwright/test';
import pg from 'pg';
import { signIn } from './helpers.ts';

test('production views, weekly records, current tasks and local content scenario in both languages', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, 'director');
  const create = async (path: string, data: object = {}) => {
    const res = await page.request.post('/api/projects' + path, { data });
    expect(res.ok(), await res.text()).toBe(true);
    return res.json();
  };
  const id = (await create('', { name: 'Production tools' })).id;
  const post = (path: string, data: object = {}) => create('/' + id + path, data);
  const board = (await post('/boards', { name: 'Build' })).id;
  for (const title of ['Docks', 'Tower', 'Forge', 'Crypt']) {
    const itemId = (await post('/backlog', { title, category: 'must' })).id;
    await post('/boards/' + board + '/scope', { itemId });
    const task = (
      await post('/backlog/' + itemId + '/tasks', { title: 'Light', category: 'content' })
    ).id;
    await post('/tasks/' + task + '/complete');
    await post('/backlog/' + itemId + '/accept');
  }
  const db = new pg.Client({
    connectionString:
      process.env.TEST_DATABASE_URL ?? 'postgres://gameweld:gameweld@localhost:5433/gameweld_test',
  });
  await db.connect();
  try {
    await db.query("UPDATE projects SET created_at=now()-interval '16 weeks' WHERE id=$1", [id]);
    await db.query(
      "UPDATE backlog_items SET created_at=created_at-interval '2 weeks' WHERE project_id=$1",
      [id],
    );
    await db.query(
      "UPDATE activity SET created_at=created_at-interval '2 weeks' WHERE project_id=$1",
      [id],
    );
    await db.query(
      "UPDATE acceptances SET accepted_at=accepted_at-interval '2 weeks' WHERE item_id IN (SELECT id FROM backlog_items WHERE project_id=$1)",
      [id],
    );
    const itemId = (await post('/backlog', { title: 'Tower annex', category: 'should' })).id;
    await post('/boards/' + board + '/scope', { itemId });
    await post('/backlog/' + itemId + '/tasks', { title: 'Window frame', category: 'assets' });
    const overview = '/projects/' + id + '/overview';
    await page.goto(overview + '?view=scope&weeks=8');
    const nav = page.locator('.production-nav');
    const stats = page.locator('.production-stats');
    await expect(stats).toContainText('Entered 4');
    await page.getByText('Show as a table').click();
    await expect(page.locator('.production-panel tbody tr')).toHaveCount(8);
    await page.getByText('Explore records').click();
    await page.getByLabel('Detail period').selectOption('period');
    await expect(page.locator('.production-details a')).toHaveCount(4);
    await nav.getByText('Flow').click();
    await expect(stats).toContainText('First 4');
    await expect(page.getByRole('link', { name: 'Tower annex' })).toBeVisible();
    await nav.getByText('Changes').click();
    await expect(stats).toContainText('0 of 4');
    const show = page.getByRole('button', { name: '+1 · Details' });
    await show.click();
    await expect(
      page.locator('tr:has(button[aria-expanded=true]) + tr .production-details'),
    ).toContainText('Window frame');
    await page.getByRole('button', { name: 'Close details' }).click();
    await expect(show).toBeFocused();
    await nav.getByText('Content pace').click();
    await expect(page.getByText('Select at least three comparable layers.')).toBeVisible();
    for (const checkbox of await page.locator('.production-choice input').all())
      await checkbox.check();
    await expect(page.locator('.production-reading b')).toHaveText('3');
    await page.getByRole('slider').press('ArrowRight');
    await expect(page.locator('.production-reading b')).toHaveText('3.5');
    await page.getByRole('searchbox').fill('docks');
    await expect(page.locator('.production-choice')).toHaveCount(1);
    await expect(page.locator('.production-reading b')).toHaveText('3.5');
    await page.getByRole('button', { name: 'Polski' }).click();
    await expect(page.locator('.production-reading b')).toHaveText('3,5');
    await page.getByLabel('Pełne tygodnie').selectOption('4');
    await expect(page.locator('.production-reading b')).toHaveText('7');
    await nav.getByText('Stan projektu').click();
    await page.getByTestId('project-map').waitFor();
    await nav.getByText('Tempo treści').click();
    await expect(page.getByLabel('Pełne tygodnie')).toHaveValue('4');
    await expect(page.locator('.production-reading b')).toHaveText('7');
    await page.setViewportSize({ width: 320, height: 640 });
    await page.emulateMedia({ colorScheme: 'dark' });
    for (const [view, heading] of [
      ['Tempo treści', 'Porównywalne warstwy'],
      ['Przepływ', 'Akceptacje w tygodniu'],
      ['Zmiany', 'Ukończenia na Tablicy'],
      ['Zakres', 'Must Have na koniec tygodnia'],
    ] as const) {
      await nav.getByText(view, { exact: true }).click();
      await expect(page.getByRole('heading', { name: heading })).toBeVisible();
      if (view === 'Tempo treści') {
        const slider = page.getByRole('slider');
        expect(await slider.evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(
          await page
            .locator('.production-choice')
            .first()
            .evaluate((el) => el.getBoundingClientRect().top),
        );
        await page.locator('.production-jump').click();
        await expect(slider).toBeFocused();
        await expect(slider).toBeInViewport();
      }
      if (view === 'Zmiany') {
        const row = page.locator('.production-list').first();
        expect(
          await row.locator('.table-scroll').evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBeLessThanOrEqual(1);
        await row.getByRole('button', { name: /\+1/ }).click();
        await expect(page.locator('.production-details')).toContainText('Window frame');
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        320,
      );
    }
    await page.locator('.production-plot select').selectOption({ index: 1 });
    await expect(page.locator('.production-reading')).toContainText('Weszło');
    await page.goBack();
    await expect(page.getByRole('heading', { name: 'Ukończenia na Tablicy' })).toBeVisible();
    expect(errors).toEqual([]);
  } finally {
    // Restore project ordering for later tests even if an assertion fails.
    try {
      await db.query("UPDATE projects SET created_at=created_at+interval '16 weeks' WHERE id=$1", [
        id,
      ]);
    } finally {
      await db.end();
    }
  }
});

test('pace retries the same cursor and keeps the selected page across refreshes', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'Demo project' }).click();
  const project = page.url().split('/projects/')[1]!.split('/')[0]!;
  const rows = Array.from({ length: 100 }, (_, i) => ({
    id: String(i),
    itemId: String(i),
    title: 'Room ' + i,
    metric: 'pace_candidates',
    archived: false,
    at: '2026-03-02T10:00:00Z',
  }));
  let version = 0;
  const cursors: string[] = [];
  await page.route('**/overview/production?*', (route) => {
    const asOf = new Date(Date.UTC(2026, 3, 1, 1, 0, version++)).toISOString();
    return route.fulfill({
      json: {
        asOf,
        from: '2026-02-02T00:00:00Z',
        to: '2026-03-30T00:00:00Z',
        tz: 'UTC',
        view: 'pace',
        weeksRequested: 8,
        completeWeeks: 8,
        gaps: [],
        candidates: { asOf, total: 100, nextCursor: 'second', rows: rows.slice(0, 50) },
      },
    });
  });
  await page.route('**/overview/production/details?*', (route) => {
    cursors.push(new URL(route.request().url()).searchParams.get('cursor') ?? '');
    if (cursors.length === 1) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({
      json: { asOf: '2026-04-01T01:00:00Z', total: 100, nextCursor: null, rows: rows.slice(50) },
    });
  });
  await page.goto('/projects/' + project + '/overview?view=pace&weeks=8');
  const choices = page.locator('.production-choice');
  await page.getByRole('button', { name: 'Show more', exact: true }).click();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(choices).toHaveCount(100);
  expect(cursors).toEqual(['second', 'second']);
  await choices.nth(80).locator('input').check();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(() => cursors.length).toBeGreaterThan(2);
  await expect(page.locator('.production-panel [role=status]')).toHaveCount(0);
  await expect(choices).toHaveCount(100);
  await expect(choices.nth(80).locator('input')).toBeChecked();
  await page.getByRole('button', { name: 'Selected only (1)' }).click();
  await expect(choices).toHaveCount(1);
  await expect(choices).toContainText('Room 80');
});

test('observer can read the original overview without requesting production history', async ({
  page,
}) => {
  const reports: string[] = [];
  page.on('request', (req) => {
    if (req.url().includes('/overview/production')) reports.push(req.url());
  });
  await signIn(page, 'observer');
  await page.getByRole('link', { name: 'Demo project' }).click();
  const id = page.url().split('/projects/')[1]!.split('/')[0]!;
  await page.goto('/projects/' + id + '/overview?view=flow');
  await expect(page.getByTestId('project-map')).toBeVisible();
  await expect(page.locator('.production-nav')).toHaveCount(0);
  expect(reports).toEqual([]);
});

test('incomplete history, retry and stale responses', async ({ page }) => {
  await signIn(page, 'director');
  const project = (
    await (await page.request.post('/api/projects', { data: { name: 'First week' } })).json()
  ).id;
  const url = '/projects/' + project + '/overview';
  await page.route(
    '**/overview/production?*',
    (route) => route.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto(url + '?view=flow&weeks=4');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('No full week yet')).toBeVisible();
  await expect(page.getByText('No active Workboard')).toBeVisible();
  await expect(page.locator('.production-stats .stat-value').first()).toHaveText('—');
  await page.route('**/overview/production?*', async (route) => {
    if (route.request().url().includes('scope')) await new Promise((r) => setTimeout(r, 500));
    await route.continue();
  });
  const loading = page.waitForRequest(
    (r) => r.url().includes('production?') && r.url().includes('scope'),
  );
  const nav = page.locator('.production-nav');
  await nav.getByText('Scope').click();
  await loading;
  await nav.getByText('Changes').click();
  await expect(page.getByRole('heading', { name: 'Workboard completions' })).toBeVisible();
  await expect(page.getByLabel('Full weeks')).toHaveValue('4');
  await page.getByText('Weekly breakdown').click();
  await expect(page.locator('.production-panel tbody tr')).toHaveCount(4);
});
