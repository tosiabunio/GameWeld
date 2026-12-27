import { expect, type Page } from '@playwright/test';
import type { ProjectSummary } from '@gameweld/domain';
import type { BoardView } from '@gameweld/domain';
import manifest from '../package.json' with { type: 'json' };
import { taskModal } from '../e2e/helpers.ts';
import { demoPath, fits, loadedJson, openPage, projects, snapshot, test } from './helpers.ts';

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

    const next = locale === 'pl-PL' ? 'en' : 'pl';
    await dialog.locator(`button[lang="${next}"]`).click();
    await expect(dialog).toHaveAttribute('lang', next);
    await expect(dialog.locator('h3')).toHaveText(
      next === 'pl'
        ? [releases[0].title, releases[1].translations.pl.title]
        : [releases[0].translations.en.title, releases[1].title],
    );
    await expect(dialog.locator('.rich-text li')).toHaveCount(2);
    await snapshot(page, 'changelog-switched');
  });

  test('method article', async ({ page, locale }) => {
    await openPage(page, '/method');
    const method = page.locator('main.method');
    await expect(method).toHaveAttribute('lang', locale!.slice(0, 2));
    await expect(method.locator('h1')).toBeInViewport();
    await fits(method);
    // The tables are below the screenshot. On phones each row becomes a card.
    const tables = method.locator('table');
    await expect(tables).toHaveCount(3);
    if (page.viewportSize()!.width > 600) {
      const wrapped = await tables.locator('tr > :first-child').evaluateAll((cells) =>
        cells.flatMap((cell) => {
          const text = document.createRange();
          text.selectNodeContents(cell);
          const lineHeight = parseFloat(getComputedStyle(cell).lineHeight);
          return text.getBoundingClientRect().height > lineHeight + 1 ? [cell.textContent] : [];
        }),
      );
      expect(wrapped).toEqual([]);
    }
    await snapshot(page, 'method');
  });
});

// The card colour is derived from the project's randomly generated ID. Give the
// demo card a stable ID only in screenshots that never follow the project link.
async function openProjectList(page: Page) {
  await page.route('**/api/projects', async (route) => {
    const response = await route.fetch();
    const list: ProjectSummary[] = await response.json();
    await route.fulfill({
      response,
      json: list.map((project) =>
        project.name === 'Demo project'
          ? { ...project, id: '00000000-0000-4000-8000-000000000000' }
          : project,
      ),
    });
  });
  await projects(page);
}

test('projects and new project form', async ({ page }) => {
  await openProjectList(page);
  await snapshot(page, 'projects');
  await page.locator('a[href="/projects/new"]').click();
  await expect(page.locator('form input[required]').first()).toBeFocused();
  await fits(page.locator('form.form'));
  await snapshot(page, 'new-project', { fullPage: true });
});

test('user profile, picture and language preference', async ({ page }) => {
  await openProjectList(page);
  await Promise.all([
    expect(loadedJson(page, '**/api/me/avatar')).resolves.toBeNull(),
    expect(loadedJson(page, '**/api/me/tokens')).resolves.toEqual([]),
    page.locator('.topbar .me').click(),
  ]);
  const profile = page.getByRole('dialog');
  await expect(profile.locator('.profile-card strong')).toHaveText('Dana Director');
  const language = profile.getByRole('navigation', { name: /^(Language|Język)$/ });
  await expect(language.getByRole('button', { name: /^Auto/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await fits(profile);
  await fits(profile.locator('.token-form'));
  await fits(language);
  const choices = language.getByRole('button');
  await expect(choices).toHaveText(['Auto', 'English', 'Polski']);
  for (const choice of await choices.all()) await fits(choice);
  await snapshot(page, 'profile');
});

test('notification panel', async ({ page }) => {
  await openProjectList(page);
  await Promise.all([
    expect(loadedJson(page, '**/api/notifications')).resolves.toMatchObject({
      unread: 0,
      waiting: [],
      notifications: [],
    }),
    page.locator('.topbar .bell').click(),
  ]);
  const panel = page.getByTestId('notifications');
  await expect(panel.locator('p.muted')).toBeVisible();
  await fits(panel);
  // WebKit rounds the scrollport of a panel with fractional line heights. Check the
  // entire outer box and verify that none of the empty state needs scrolling.
  const popover = page.locator('.notifications-popover');
  await expect(popover).toBeInViewport({ ratio: 1 });
  await fits(popover);
  expect(await popover.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
  await snapshot(page, 'notifications');
});

test('Backlog lanes and quick open results', async ({ page }) => {
  await openPage(page, demoPath() + '/backlog');
  await expect(page.getByTestId('item-card')).toHaveCount(4);
  const first = page
    .getByTestId('lane-must')
    .getByRole('link', { name: 'Ranged enemy', exact: true });
  await expect(first).toBeInViewport();
  await fits(page.locator('.section-head'));
  await snapshot(page, 'backlog');

  await Promise.all([loadedJson(page, '**/api/projects'), page.locator('.palette-button').click()]);
  const palette = page.getByRole('dialog');
  await palette.getByRole('searchbox').fill('swoop');
  await expect(palette.getByRole('option')).toHaveText([/Swoop animation/, /Flying enemy/]);
  await fits(palette);
  await snapshot(page, 'quick-open');
});

test('Breakdown navigation, selected item and task details', async ({ page }) => {
  await openPage(page, demoPath() + '/breakdown');
  const nav = page.getByTestId('item-nav');
  await expect(nav.getByRole('link')).toHaveCount(4);
  await fits(nav);
  await snapshot(page, 'breakdown-empty');

  const item = nav.getByRole('link', { name: /Ranged enemy/ });
  await item.click();
  // On narrow screens the navigation collapses after selection.
  await expect(nav.locator('a[aria-current="page"]')).toContainText('Ranged enemy');
  if (await page.locator('.item-nav-toggle').isVisible()) await expect(nav).toBeHidden();
  await expect(page.locator('.item-intro .description-text p')).toBeVisible();
  await expect(page.getByTestId('task-row')).toHaveCount(3);
  await expect(page.getByTestId('dependencies').locator('select option')).toHaveCount(4);
  await fits(page.locator('.item-intro .description-text'));
  await fits(page.locator('.breakdown-tasks'));
  await snapshot(page, 'breakdown', { fullPage: true });

  // This page alone gets a checklist item. No writes to the shared project.
  await page.route(/[/]api[/]projects[/][^/]+[/]tasks[/][^/?]+$/, async (route) => {
    const response = await route.fetch();
    const task = await response.json();
    await route.fulfill({
      response,
      json: {
        ...task,
        checklist: { total: 1, done: 0 },
        checklistItems: [{ id: 'aim', title: 'Check aim', done: false }],
      },
    });
  });
  await page.getByTestId('tasks-code').getByRole('link', { name: 'Targeting' }).click();
  const dialog = taskModal(page);
  await expect(dialog.locator('.description-text li')).toHaveCount(2);
  await fits(dialog);
  await snapshot(page, 'task');
  const list = dialog.getByTestId('checklist');
  await fits(list.locator('form'));
  await list.getByRole('button', { name: 'Check aim', exact: true }).click();
  const edit = list.locator('li form');
  await edit.getByRole('textbox').fill('Check aim '.repeat(24));
  await fits(edit);
  await fits(edit.locator('.edit-actions'));
  await expect(edit.getByRole('button')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(edit).toHaveCount(0);
  await list.locator('.checklist-remove').click();
  const confirmation = dialog.locator('.step-delete-dialog');
  await fits(confirmation);
  await fits(confirmation.locator('.action-foot'));
  await expect(confirmation).toBeInViewport({ ratio: 1 });
});

test('My tasks before and after assignment', async ({ page }) => {
  const project = demoPath();
  await Promise.all([
    expect(loadedJson(page, '**/api/projects/*/my-tasks')).resolves.toEqual([]),
    openPage(page, project + '/my-tasks'),
  ]);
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
  await cards.first().locator('button:has(+ .personal-menu)').click();
  await fits(page.locator('.personal-menu:popover-open'));
  await snapshot(page, 'personal-actions');
});

test('project settings and members', async ({ page }) => {
  const project = demoPath();
  await Promise.all([loadedJson(page, '**/api/users'), openPage(page, project + '/settings')]);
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
