import { expect, test } from '@playwright/test';
import releases from '../changelog.json' with { type: 'json' };
import manifest from '../package.json' with { type: 'json' };
import { signIn } from './helpers.ts';

const version = `v${manifest.version}`;

test('the public changelog opens on demand, newest first, and returns focus on Escape', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => requests.push(request.url()));
  await page.goto('/');
  const trigger = page.getByRole('button', { name: `${version} – Changelog` });
  await expect(trigger).toBeVisible();
  expect(requests.some((url) => url.includes('/assets/changelog-'))).toBe(false);
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Changelog' });
  await expect(dialog.locator('.release-meta strong').first()).toHaveText(version);
  const latest: {
    title: string;
    translations?: Record<string, { title?: string; body?: string }>;
  } = releases[0]!;
  await expect(dialog.getByRole('heading', { level: 3 }).first()).toHaveText(
    latest.translations?.en?.title ?? latest.title,
  );
  await expect(dialog.locator('time').first()).toHaveAttribute('datetime', releases[0]!.mergedAt);
  const recent = releases.slice(0, 10);
  await expect(dialog.locator('.release-meta strong')).toHaveText(
    recent.map((r) => `v${r.version}`),
  );
  const pr = recent.find((release) => release.pr)?.pr;
  if (pr) {
    await expect(dialog.locator('.release-meta a').first()).toHaveAttribute(
      'href',
      `https://github.com/tosiabunio/GameWeld/pull/${pr}`,
    );
  }
  expect(requests.some((url) => new URL(url).hostname.endsWith('github.com'))).toBe(false);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test('older entries load on request and PR text renders as Markdown without embedded HTML or images', async ({
  page,
}) => {
  const history = Array.from({ length: 11 }, (_, i) => ({
    ...releases[0],
    translations: undefined,
    version: `1.0.${11 - i}`,
    title: `Change ${11 - i}`,
    body:
      i === 10 ? '**Added** a board. <b>HTML</b> ![preview](https://example.org/image.png)' : '',
  }));
  await page.route('**/assets/changelog-*.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export default ${JSON.stringify(history)};`,
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: `${version} – Changelog` }).click();
  const dialog = page.getByRole('dialog', { name: 'Changelog' });
  const more = dialog.getByRole('button', { name: 'Show older versions' });
  await expect(more).toBeVisible();
  await expect(dialog.getByText('Change 1', { exact: true })).toHaveCount(0);
  await more.click();
  await expect(dialog.getByText('Change 1', { exact: true })).toBeVisible();
  await expect(dialog.locator('.rich-text strong')).toHaveText('Added');
  await expect(dialog.locator('b, img')).toHaveCount(0);
  await expect(dialog.getByRole('link', { name: 'preview' })).toHaveAttribute(
    'href',
    'https://example.org/image.png',
  );
  await expect(more).toHaveCount(0);
});

test('the version and home link work independently inside a project and on the method page', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'Demo project' }).click();
  await expect(page.getByTestId('backlog')).toBeVisible();
  const url = page.url();
  await page.setViewportSize({ width: 320, height: 640 });
  const trigger = page.getByRole('button', { name: `${version} – Changelog` });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Changelog' });
  await expect(dialog.locator('.release-meta strong').first()).toHaveText(version);
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(url);
  await expect(trigger).toBeFocused();
  await page.getByRole('link', { name: 'GameWeld', exact: true }).click();
  await expect(page.getByTestId('project-card').first()).toBeVisible();

  await page.evaluate(() => localStorage.setItem('gameweld:lang', 'pl'));
  await page.goto('/method');
  await page.getByRole('button', { name: `${version} – Historia zmian` }).click();
  const polish = page.getByRole('dialog', { name: 'Historia zmian' });
  await expect(polish.locator('.release-meta strong').first()).toHaveText(version);
  await polish.getByRole('button', { name: 'Zamknij' }).click();
  await expect(page).toHaveURL(/\/method$/);
});

test('switching languages on sign-in changes the changelog and keeps originals available', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const languages = page.getByRole('navigation', { name: 'Language' });
  await expect(languages.locator('[aria-current]')).toHaveText('English');
  const polish = languages.getByRole('button', { name: 'Polski' });
  await expect(polish).toBeInViewport({ ratio: 1 });
  await polish.press('Enter');
  await expect(
    page.getByRole('navigation', { name: 'Język' }).locator('[aria-current]'),
  ).toHaveText('Polski');
  await expect(page).toHaveURL(/\/$/);
  const trigger = page.getByRole('button', { name: `${version} – Historia zmian` });
  await expect(trigger).toBeInViewport({ ratio: 1 });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'Historia zmian' });
  const more = dialog.getByRole('button', { name: 'Pokaż starsze wersje' });
  await expect(dialog.locator('.release-meta').first()).toBeVisible();
  while (await more.isVisible()) await more.click();
  const entry = dialog
    .locator('.changelog-body > ol > li')
    .filter({ has: page.getByText('v1.0.125', { exact: true }) });
  await expect(entry.getByRole('heading')).toHaveText('Historia zmian po kliknięciu numeru wersji');
  await expect(entry.locator('.rich-text li')).toHaveCount(3);
  await expect(entry.locator('.rich-text code')).toHaveText('main');
  await entry.getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(entry.getByRole('heading')).toHaveText(
    'Open the GameWeld changelog from the version number',
  );
  await expect(entry.locator('.rich-text')).toContainText('Click the version number');
  await expect(dialog.getByRole('heading', { name: /Automatyczne zwiększanie/ })).toBeVisible();
  await entry.getByRole('button', { name: 'Pokaż tłumaczenie' }).click();
  await expect(entry.locator('.rich-text')).toContainText('Kliknij numer wersji');
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(languages.locator('[aria-current]')).toHaveText('English');
  await page.getByRole('button', { name: `${version} – Changelog` }).click();
  const english = page.getByRole('dialog', { name: 'Changelog' });
  await expect(english.locator('.release-meta strong').first()).toHaveText(version);
  await expect(english.getByRole('button', { name: 'Close' })).toBeVisible();
});

test('English readers see translated Polish notes, with the original for any missing field', async ({
  page,
}) => {
  const history = [
    {
      ...releases[0],
      title: 'Nowe zadania',
      body: 'Dodaj **zadanie**.',
      translations: { en: { title: 'New tasks', body: 'Add a **task**.' } },
    },
    {
      ...releases[1],
      title: 'New projects',
      body: 'Nowy projekt.',
      translations: { en: { body: 'New project.' } },
    },
    {
      ...releases[2],
      title: 'Original title',
      body: 'Original description.',
      translations: undefined,
    },
  ];
  await page.route('**/assets/changelog-*.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export default ${JSON.stringify(history)};`,
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: `${version} – Changelog` }).click();
  const dialog = page.getByRole('dialog', { name: 'Changelog' });
  await expect(dialog.locator('h3')).toHaveText(['New tasks', 'New projects', 'Original title']);
  await expect(dialog.locator('.rich-text')).toHaveText([
    'Add a task.',
    'New project.',
    'Original description.',
  ]);
  await expect(dialog.locator('.rich-text strong')).toHaveText('task');
  await expect(dialog.getByRole('button', { name: 'Show original' })).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Show original' }).first().click();
  await expect(dialog.locator('.rich-text strong')).toHaveText('zadanie');
});
