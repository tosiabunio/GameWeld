import { expect, test, type Page } from '@playwright/test';
import pg from 'pg';
import { openLivePage, saveMove, signIn } from './helpers.ts';

test.use({ timezoneId: 'Europe/Warsaw' });
// 61 days earlier is Jan 1 in Warsaw but still Dec 31 in UTC.
const referenceTime = Date.parse('2026-03-02T23:30:00Z');

/** The browser tests share the server's database, where acceptances can be moved back in time. */
const databaseUrl =
  process.env.TEST_DATABASE_URL ?? 'postgres://gameweld:gameweld@localhost:5433/gameweld_test';

async function newProject(page: Page, name: string) {
  await signIn(page, 'director');
  const post = async (url: string, data: object = {}) =>
    (await page.request.post(`/api${url}`, { data })).json();
  const project = (await post('/projects', { name })).id as string;
  return { project, post };
}

test('a long lane shows fifty cards, keeps its head and form in sight, and shows what joins it', async ({
  page,
}) => {
  const { project, post } = await newProject(page, 'Long lane');
  for (let n = 1; n <= 60; n++)
    await post(`/projects/${project}/backlog`, { title: `Level ${n}`, category: 'must' });
  await post(`/projects/${project}/backlog`, { title: 'Side quest', category: 'should' });
  await page.goto(`/projects/${project}/backlog`);
  const must = page.getByTestId('lane-must');
  const cards = must.getByTestId('item-card');
  await expect(cards).toHaveCount(50);
  await expect(must.locator('h3 .count')).toHaveText('60');
  await expect(must.getByRole('button', { name: 'Show 10 more' })).toBeAttached();

  // The lane fits the window: its cards scroll inside it, and the form for a new item is in sight.
  const lane = (await must.boundingBox())!;
  expect(lane.y + lane.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await expect(must.getByLabel('New item in Must Have')).toBeInViewport();
  const body = must.locator('.lane-body');
  expect(await body.evaluate((el) => el.scrollHeight > el.clientHeight + 100)).toBe(true);

  // A new item shows, though the lane already shows fifty.
  await must.getByLabel('New item in Must Have').fill('Bonus level');
  await must.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(cards.filter({ hasText: 'Bonus level' })).toHaveCount(1);
  await expect(cards).toHaveCount(51);

  // Moved one place down, past the first fifty, a card stays in sight.
  // The menu closes when anything scrolls, so the card is brought into view first.
  await cards.filter({ hasText: 'Level 50' }).scrollIntoViewIfNeeded();
  await must.getByRole('button', { name: 'Level 50 actions', exact: true }).click();
  await page.getByRole('button', { name: 'Move Level 50 down' }).click();
  await expect(cards).toHaveCount(52);
  await expect(cards.nth(49)).toContainText('Level 51');
  await expect(cards.nth(50)).toContainText('Level 50');
  await expect(cards.nth(51)).toContainText('Bonus level');

  // A card dragged into the lane, scrolled to its end, lands where it was dropped.
  await body.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const target = (await cards.filter({ hasText: 'Level 49' }).boundingBox())!;
  const from = (await page.getByTestId('lane-should').getByTestId('item-card').boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 12);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 10, from.y + 20, { steps: 4 });
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2 - 10, {
    steps: 12,
  });
  await saveMove(page, () => page.mouse.up());
  await expect(page.getByTestId('lane-should').getByTestId('item-card')).toHaveCount(0);
  await expect(cards.nth(48)).toContainText('Side quest');
  await expect(cards.nth(49)).toContainText('Level 49');

  // The rest, and back to the first page.
  await must.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(cards).toHaveCount(62);
  await must.getByRole('button', { name: 'Show fewer' }).click();
  await expect(cards).toHaveCount(50);
});

test('Done shows what was accepted lately, and the rest by month behind "Show older"', async ({
  page,
}) => {
  await page.clock.setFixedTime(referenceTime);
  const { project, post } = await newProject(page, 'Long done');
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  const accepted = async (title: string, daysAgo: number) => {
    const item = (await post(`/projects/${project}/backlog`, { title, category: 'must' })).id;
    const task = (
      await post(`/projects/${project}/backlog/${item}/tasks`, { title: 'Work', category: 'code' })
    ).id;
    await post(`/projects/${project}/tasks/${task}/complete`);
    await post(`/projects/${project}/backlog/${item}/accept`);
    await db.query('UPDATE acceptances SET accepted_at = $2 WHERE item_id = $1', [
      item,
      new Date(referenceTime - daysAgo * 86_400_000),
    ]);
  };
  try {
    for (let n = 1; n <= 12; n++) await accepted(`Recent ${n}`, n);
    for (let n = 1; n <= 8; n++) await accepted(`Old ${n}`, 60 + n);
  } finally {
    await db.end();
  }

  await page.goto(`/projects/${project}/backlog`);
  const done = page.getByTestId('lane-done');
  const cards = done.getByTestId('item-card');
  // The twelve accepted in the last 30 days, newest first; the lane still counts all twenty.
  await expect(cards).toHaveCount(12);
  await expect(cards.first()).toContainText('Recent 1');
  await expect(cards.last()).toContainText('Recent 12');
  await expect(done.locator('h3 .count')).toHaveText('20');

  // The older ones come by month, and a month folds away.
  await done.getByRole('button', { name: 'Show 8 older' }).click();
  await expect(cards).toHaveCount(20);
  const heading = done.getByRole('button', { name: /^January 2026/i });
  await expect(done.getByRole('button', { name: /^December 2025/i })).toBeVisible();
  await expect(heading).toBeVisible();
  await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await expect(cards.filter({ hasText: 'Old 1' })).toHaveCount(0);
  await expect(cards.filter({ hasText: 'Old 2' })).toHaveCount(1);
  // The month has a new label but keeps its identity and its folded state.
  await page.getByTestId('current-user').click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('pl');
  await page.getByRole('button', { name: 'Zamknij profil' }).click();
  const translated = done.getByRole('button', { name: /^Styczeń 2026/i });
  await expect(translated).toHaveAttribute('aria-expanded', 'false');
  await expect(cards.filter({ hasText: 'Old 1' })).toHaveCount(0);
  await page.getByTestId('current-user').click();
  await page.getByRole('combobox', { name: 'Język' }).selectOption('en');
  await page.getByRole('button', { name: 'Close profile' }).click();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await heading.click();
  await expect(cards.filter({ hasText: 'Old 1' })).toHaveCount(1);
  await done.getByRole('button', { name: 'Show fewer' }).click();
  await expect(cards).toHaveCount(12);

  // A search looks through all of Done.
  await page.getByRole('button', { name: 'Search titles' }).click();
  await page.getByRole('searchbox').fill('Old 3');
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Close search' }).click();
  await expect(cards).toHaveCount(12);

  // A longer window, for this viewer, in this browser.
  await page.getByRole('button', { name: 'Display options' }).click();
  await page.getByLabel('Done shows items accepted').selectOption({ label: 'in the last 90 days' });
  await page.keyboard.press('Escape');
  await expect(cards).toHaveCount(20);
  await page.reload();
  await expect(cards).toHaveCount(20);
  await page.getByRole('button', { name: 'Display options' }).click();
  await page.getByLabel('Done shows items accepted').selectOption({ label: 'in the last 30 days' });
  await page.keyboard.press('Escape');
  await expect(cards).toHaveCount(12);

  // Hidden in the Backlog, they are still Done in the Overview's figures.
  const overview = await (await page.request.get(`/api/projects/${project}/overview`)).json();
  expect(overview.items.filter((i: { state: string }) => i.state === 'done')).toHaveLength(20);
});

test('Backlog loads Done incrementally and a title search reaches the oldest page', async ({
  page,
}) => {
  await page.clock.setFixedTime(referenceTime);
  const { project, post } = await newProject(page, 'History window');
  const db = new pg.Client({ connectionString: databaseUrl });
  await db.connect();
  try {
    await db.query(
      `WITH added AS (
      INSERT INTO backlog_items(project_id,title,category,state,rank)
      SELECT $1,'Level '||i,'must','done','a0' FROM generate_series(1,110) i RETURNING id,title
    )
    INSERT INTO acceptances(item_id,accepted_by,accepted_at)
    SELECT added.id,m.user_id,$2::timestamptz-split_part(title,' ',2)::int*interval '1 minute'
    FROM added JOIN project_memberships m ON m.project_id=$1`,
      [project, new Date(referenceTime)],
    );
  } finally {
    await db.end();
  }
  await post('/projects/' + project + '/boards', { name: 'Current' });
  const reads: URL[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (req.method() === 'GET' && url.pathname.startsWith('/api/projects/' + project + '/'))
      reads.push(url);
  });
  await page.goto('/projects/' + project + '/backlog');
  const lane = page.getByTestId('lane-done');
  const cards = lane.getByTestId('item-card');
  await expect(cards).toHaveCount(50);
  await expect(lane.locator('h3 .count')).toHaveText('110');
  expect(reads.some((url) => url.pathname.endsWith('/board'))).toBe(false);
  expect(reads.some((url) => url.pathname.endsWith('/board/scope-summary'))).toBe(true);
  expect(
    reads
      .filter((url) => url.pathname.endsWith('/backlog'))
      .every((url) => url.searchParams.get('state') === 'open,ready_for_review'),
  ).toBe(true);
  expect(reads.some((url) => url.searchParams.has('beforeId'))).toBe(false);
  await lane.getByRole('button', { name: 'Show 50 older' }).click();
  await expect(cards).toHaveCount(100);
  expect(reads.some((url) => url.searchParams.has('beforeId'))).toBe(true);
  await lane.getByRole('button', { name: 'Show fewer' }).click();
  await expect(cards).toHaveCount(50);
  await page.getByRole('button', { name: 'Search titles' }).click();
  await page.getByRole('searchbox').fill('Level 110');
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('Level 110');
  await expect(lane.locator('h3 .count')).toHaveText('1/110');
});

test('a developer skips board reads and foreign comments do not reload the Backlog', async ({
  page,
  browser,
}) => {
  const { project, post } = await newProject(page, 'Live backlog');
  const p = '/projects/' + project;
  await post(p + '/members', { email: 'developer@gameweld.local', roles: ['developer'] });
  const item = await post(p + '/backlog', { title: 'Flight', category: 'must' });
  const task = await post(p + '/backlog/' + item.id + '/tasks', {
    title: 'Work',
    category: 'code',
  });
  const other = await browser.newPage();
  try {
    await signIn(other, 'developer');
    const reads: string[] = [];
    other.on('request', (req) => {
      const path = new URL(req.url()).pathname;
      if (
        req.method() === 'GET' &&
        (path.startsWith('/api' + p + '/backlog') || path.startsWith('/api' + p + '/board'))
      )
        reads.push(path);
    });
    await Promise.all([
      other.waitForResponse('**/api/notifications'),
      openLivePage(other, p + '/backlog'),
    ]);
    await expect(other.getByTestId('lane-must').getByTestId('item-card')).toHaveCount(1);
    expect(reads.some((path) => path.includes('/board'))).toBe(false);
    const count = reads.length;
    // The bell refreshes after the project's debounced update for this same live event.
    const [refresh] = await Promise.all([
      other.waitForResponse('**/api/notifications'),
      post(p + '/tasks/' + task.id + '/comments', { body: 'Comment only' }),
    ]);
    expect(refresh.ok()).toBe(true);
    await refresh.body();
    expect(reads).toHaveLength(count);
    await post(p + '/backlog', { title: 'Visible change', category: 'must' });
    await expect(other.getByTestId('lane-must').getByTestId('item-card')).toHaveCount(2);
    expect(reads.length).toBeGreaterThan(count);
  } finally {
    await other.close();
  }
});
