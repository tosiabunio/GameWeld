import { expect, test } from '@playwright/test';
import releases from '../changelog.json' with { type: 'json' };
import manifest from '../package.json' with { type: 'json' };
import { pauseDownload, signIn } from './helpers.ts';

const version = `v${manifest.version}`;
test.use({ timezoneId: 'UTC' });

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

test('switching inside the dialog keeps the same window and page language, even offline', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const trigger = page.getByRole('button', { name: `${version} – Changelog` });
  await trigger.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.locator('h3').first()).toBeVisible();
  const opened = await dialog.elementHandle();
  const english = dialog.getByRole('button', { name: 'English', exact: true });
  const polish = dialog.getByRole('button', { name: 'Polski', exact: true });
  await page.context().setOffline(true);
  await polish.press('Enter');
  await expect(dialog).toHaveAccessibleName('Historia zmian');
  await expect(dialog).toHaveAttribute('lang', 'pl');
  await expect(dialog.getByRole('navigation', { name: 'Język' })).toBeVisible();
  await expect(polish).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Zamknij' })).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator('time').first()).toHaveText(
    new Intl.DateTimeFormat('pl', { dateStyle: 'long', timeZone: 'UTC' }).format(
      new Date(releases[0]!.mergedAt),
    ),
  );
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await english.click();
  await expect(dialog).toHaveAccessibleName('Changelog');
  await expect(dialog).toHaveAttribute('lang', 'en');
  await polish.click();
  await expect(dialog).toHaveAccessibleName('Historia zmian');
  expect(await opened.evaluate((el) => el.isConnected && el.matches('dialog[open]'))).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await trigger.click();
  await expect(dialog).toHaveAccessibleName('Changelog');
  await page.context().setOffline(false);
  await page.reload();
  await expect(trigger).toBeVisible();
});

test('loading and retry controls follow the dialog language too', async ({ page }) => {
  const download = pauseDownload();
  await page.route('**/assets/changelog-*.js', async (route) => {
    await download.pending;
    await route.abort();
  });
  await page.goto('/');
  await page.getByRole('button', { name: `${version} – Changelog` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Polski' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Wczytywanie…');
  download.resume();
  await expect(dialog.getByRole('alert')).toContainText('Nie udało się wczytać historii zmian.');
  await expect(dialog.getByRole('button', { name: 'Spróbuj ponownie' })).toBeVisible();
  await dialog.getByRole('button', { name: 'English' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Could not load the changelog.');
  await expect(dialog.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test('switching languages keeps loaded releases and the reader’s place when translated text wraps', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 680 });
  const history = Array.from({ length: 24 }, (_, i) => ({
    ...releases[0],
    version: `2.0.${24 - i}`,
    title: `Change ${i + 1}`,
    body: 'A short note.',
    translations: {
      pl: {
        title: `Zmiana ${i + 1}`,
        body:
          '- ' +
          'Dłuższy opis zmian wprowadzonych w tej wersji aplikacji. '.repeat(i === 12 ? 12 : 1) +
          '\n- Druga pozycja.',
      },
    },
  }));
  await page.route('**/assets/changelog-*.js', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `export default ${JSON.stringify(history)};`,
    }),
  );
  await page.goto('/');
  await page.getByRole('button', { name: `${version} – Changelog` }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Show older versions' }).click();
  const entries = dialog.locator('.changelog-body > ol > li');
  await expect(entries).toHaveCount(20);
  const reading = entries.nth(12);
  const before = await reading.evaluate((item) => {
    const box = item.closest('dialog')!;
    const edge = box.querySelector('header')!.getBoundingClientRect().bottom;
    box.scrollTop += item.getBoundingClientRect().top - edge + 6;
    return item.getBoundingClientRect().top;
  });
  const polish = dialog.getByRole('button', { name: 'Polski' });
  await expect(polish).toBeInViewport({ ratio: 1 });
  await polish.click();
  await expect(entries).toHaveCount(20);
  await expect(reading.locator('h3')).toHaveText('Zmiana 13');
  await expect(reading.locator('.rich-text li')).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Pokaż starsze wersje' })).toBeVisible();
  expect(
    Math.abs((await reading.evaluate((el) => el.getBoundingClientRect().top)) - before),
  ).toBeLessThan(2);
  await reading.getByRole('button', { name: 'Pokaż oryginał' }).click();
  await expect(reading.locator('h3')).toHaveText('Change 13');
  await dialog.getByRole('button', { name: 'English' }).click();
  await expect(reading.locator('.rich-text')).toHaveText('A short note.');
  await polish.click();
  await expect(reading.locator('h3')).toHaveText('Zmiana 13');
  // When the reader is deep into a long translation, its much shorter
  // original should stay in view too.
  await reading.evaluate((item) => {
    const box = item.closest('dialog')!;
    const edge = box.querySelector('header')!.getBoundingClientRect().bottom;
    const bounds = item.getBoundingClientRect();
    box.scrollTop += bounds.top - edge + bounds.height / 2;
  });
  await dialog.getByRole('button', { name: 'English' }).click();
  await expect(reading.locator('h3')).toBeInViewport({ ratio: 1 });
  await polish.click();
  await dialog.getByRole('button', { name: 'Pokaż starsze wersje' }).click();
  await expect(entries).toHaveCount(24);
  await expect(entries.last().locator('h3')).toHaveText('Zmiana 24');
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
  await dialog.getByRole('button', { name: 'Polski' }).click();
  const polish = page.getByRole('dialog', { name: 'Historia zmian' });
  await polish.getByRole('button', { name: 'Zamknij' }).click();
  await expect(page).toHaveURL(url);
  await expect(trigger).toBeFocused();
  await page.getByRole('link', { name: 'GameWeld', exact: true }).click();
  await expect(page.getByTestId('project-card').first()).toBeVisible();

  await page.evaluate(() => localStorage.setItem('gameweld:lang', 'pl'));
  await page.goto('/method');
  await page.getByRole('button', { name: `${version} – Historia zmian` }).click();
  await expect(polish.locator('.release-meta strong').first()).toHaveText(version);
  await polish.getByRole('button', { name: 'English' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page).toHaveURL(/\/method$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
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
