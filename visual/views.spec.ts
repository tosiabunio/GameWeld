import { expect, test } from '@playwright/test';
import type { BoardView } from '@gameweld/domain';
import manifest from '../package.json' with { type: 'json' };
import { taskModal } from '../e2e/helpers.ts';
import { fits, openPage, projects, snapshot } from './helpers.ts';

// Keep both translation directions and Markdown in the dialog as new releases are published.
const releases = [
  {
    version: '1.0.132',
    mergedAt: '2026-01-15T12:00:00Z',
    pr: 22,
    title: 'Automatyczne wykrywanie języka przeglądarki',
    body: 'Wybierz **Automatycznie**, aby znów korzystać z języka przeglądarki.',
    translations: {
      en: {
        title: 'Use the browser language again',
        body: 'Choose **Automatic** to follow your browser’s language again.',
      },
    },
  },
  {
    version: '1.0.130',
    mergedAt: '2026-01-12T12:00:00Z',
    pr: 20,
    title: 'Change the language from the top bar',
    body: '- Switch languages without opening your profile.\n- Keep your current task open.',
    translations: {
      pl: {
        title: 'Zmiana języka na górnym pasku',
        body: '- Zmieniaj język bez otwierania profilu.\n- Zachowaj otwarte okno zadania.',
      },
    },
  },
] as const;

test.describe('public pages', () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test('sign-in options and translated changelog', async ({ page, locale }) => {
    await page.route('**/api/auth/providers', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        json: {
          ...(await response.json()),
          oidc: [{ id: 'google', label: 'Google' }],
          demoReset: { everyHours: 24, nextAt: '2026-01-16T00:00:00Z' },
        },
      });
    });
    await page.route('**/assets/changelog-*.js', (route) =>
      route.fulfill({
        contentType: 'application/javascript',
        body: 'export default ' + JSON.stringify(releases) + ';',
      }),
    );
    await openPage(page, '/');
    await fits(page.locator('.auth-card'));
    await fits(page.getByTestId('sign-in-google'));
    await fits(page.getByTestId('persona-director'));
    await fits(page.getByTestId('demo-reset'));
    const version = page.locator('.app-version');
    await expect(version).toHaveText('v' + manifest.version);
    await expect(version).toBeInViewport({ ratio: 1 });
    // Keep the actual button and icon visible, with a stable number for this release fixture.
    await version.evaluate((button, number) => {
      for (const node of button.childNodes) {
        if (node.nodeType === Node.TEXT_NODE) {
          node.textContent = node.textContent!.replace(/\d+\.\d+\.\d+/, number);
        }
      }
    }, releases[0].version);
    await snapshot(page, 'sign-in', { fullPage: true });

    await version.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toHaveAttribute('lang', locale!.slice(0, 2));
    await expect(dialog.locator('h3')).toHaveText(
      locale === 'pl-PL'
        ? [releases[0].title, releases[1].translations.pl.title]
        : [releases[0].translations.en.title, releases[1].title],
    );
    await expect(dialog.locator('.rich-text li')).toHaveCount(2);
    await expect(dialog.locator('.modal-close')).toBeInViewport({ ratio: 1 });
    await fits(dialog);
    await fits(dialog.locator('.changelog-body'));
    await snapshot(page, 'changelog');
  });

  test('method article', async ({ page, locale }) => {
    await openPage(page, '/method');
    const method = page.locator('main.method');
    await expect(method).toHaveAttribute('lang', locale!.slice(0, 2));
    await expect(method.locator('h1')).toBeInViewport();
    await fits(method);
    await snapshot(page, 'method');
  });
});

test('projects and new project form', async ({ page }) => {
  await projects(page);
  await snapshot(page, 'projects');
  await page.locator('a[href="/projects/new"]').click();
  await expect(page.locator('form input[required]').first()).toBeFocused();
  await fits(page.locator('form.form'));
  await snapshot(page, 'new-project', { fullPage: true });
});

test('user profile, picture and language preference', async ({ page }) => {
  await projects(page);
  await Promise.all([
    page.waitForResponse('**/api/me/avatar'),
    page.waitForResponse('**/api/me/tokens'),
    page.locator('.topbar .me').click(),
  ]);
  const profile = page.getByRole('dialog');
  await expect(profile.locator('.profile-card strong')).toHaveText('Dana Director');
  const language = profile.getByRole('combobox', { name: /^(Language|Język)$/ });
  await expect(language).toHaveValue('auto');
  // A native select can clip the selected label without reporting any scrollWidth overflow.
  const clipped = await language.evaluate((select) => {
    const probe = select.cloneNode(true) as HTMLSelectElement;
    probe.style.cssText = 'position:absolute; visibility:hidden; width:max-content; max-width:none';
    select.after(probe);
    const missing = probe.getBoundingClientRect().width - select.getBoundingClientRect().width;
    probe.remove();
    return missing;
  });
  expect(clipped).toBeLessThanOrEqual(0);
  await fits(profile);
  await fits(profile.locator('.token-form'));
  await snapshot(page, 'profile');
});

test('notification panel', async ({ page }) => {
  await projects(page);
  await page.locator('.topbar .bell').click();
  const panel = page.getByTestId('notifications');
  await fits(panel);
  await expect(panel).toBeInViewport({ ratio: 1 });
  await snapshot(page, 'notifications');
});

test('Backlog lanes and quick open results', async ({ page }) => {
  await openPage(page, (await projects(page)) + '/backlog');
  await expect(page.getByTestId('item-card')).toHaveCount(4);
  const first = page
    .getByTestId('lane-must')
    .getByRole('link', { name: 'Ranged enemy', exact: true });
  await expect(first).toBeInViewport();
  await fits(page.locator('.section-head'));
  await snapshot(page, 'backlog');

  await page.locator('.palette-button').click();
  const palette = page.getByRole('dialog');
  await palette.getByRole('searchbox').fill('swoop');
  await expect(palette.getByRole('option')).toHaveText([/Swoop animation/, /Flying enemy/]);
  await fits(palette);
  await snapshot(page, 'quick-open');
});

test('Breakdown navigation, selected item and task details', async ({ page, browserName }) => {
  await openPage(page, (await projects(page)) + '/breakdown');
  const nav = page.getByTestId('item-nav');
  await expect(nav.getByRole('link')).toHaveCount(4);
  await fits(nav);
  await snapshot(page, 'breakdown-empty');

  const item = nav.getByRole('link', { name: /Ranged enemy/ });
  await item.click();
  await expect(item).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('.item-intro .description-text p')).toBeVisible();
  await expect(page.getByTestId('task-row')).toHaveCount(3);
  await fits(page.locator('.item-intro .description-text'));
  await fits(page.locator('.breakdown-tasks'));
  await snapshot(page, 'breakdown', { fullPage: true });

  // WebKit shows today's date in empty native date inputs. Keep the date deterministic
  // in this dialog without writing to the shared project or masking the field.
  if (browserName === 'webkit') {
    // The due-date badge also depends on the current year and proximity to the deadline.
    await page.clock.setFixedTime(new Date('2026-12-24T12:00:00Z'));
    await page.route('**/api/projects/*/tasks/*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        json: { ...(await response.json()), dueDate: '2030-01-15' },
      });
    });
  }
  await page.getByTestId('tasks-code').getByRole('link', { name: 'Targeting' }).click();
  const dialog = taskModal(page);
  await expect(dialog.locator('input[type=date]')).toHaveValue(
    browserName === 'webkit' ? '2030-01-15' : '',
  );
  await expect(dialog.locator('.description-text li')).toHaveCount(2);
  await expect(dialog.locator('.form.inline select option')).toHaveCount(4);
  await fits(dialog);
  await snapshot(page, 'task');
});

test('My tasks before and after assignment', async ({ page }) => {
  const project = await projects(page);
  await openPage(page, project + '/my-tasks');
  await fits(page.getByTestId('my-tasks'));
  const cards = page.getByTestId('my-task-card');
  await expect(cards).toHaveCount(0);
  await snapshot(page, 'my-tasks-empty');

  // Show seeded cards in this tab without assigning them on the shared Workboard.
  const response = await page.request.get('/api' + project + '/board');
  await expect(response).toBeOK();
  const board: BoardView = await response.json();
  const tasks = board.columns.flatMap((column) => board.cards[column.id] ?? []);
  await page.route('**/api/projects/*/my-tasks', (route) => route.fulfill({ json: tasks }));
  await page.reload();
  await expect(cards).toHaveCount(3);
  for (const card of await cards.all()) await fits(card);
  await snapshot(page, 'my-tasks', { fullPage: true });
});

test('project settings and members', async ({ page }) => {
  await openPage(page, (await projects(page)) + '/settings');
  await fits(page.locator('[aria-labelledby="settings-heading"]'));
  await expect(page.getByTestId('members-table')).toBeVisible();
  await snapshot(page, 'settings');
});

test.describe('administration', () => {
  test.use({ storageState: 'test-results/admin.json' });
  test('administration overview', async ({ page }) => {
    await openPage(page, '/admin');
    await expect(page.getByTestId('instance-people')).toBeVisible();
    await snapshot(page, 'admin');
  });
});
