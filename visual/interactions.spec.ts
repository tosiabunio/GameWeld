import { expect, type Locator, type Page } from '@playwright/test';
import type { ActivityEntry, BacklogItemDetail } from '@gameweld/domain';
import { fits, openPage, projects, snapshot, test } from './helpers.ts';

// Keep surrounding content for floating panels so a misplaced menu is visible in the diff.
async function popup(trigger: Locator, selector: string, name: string) {
  const page = trigger.page();
  const panel = page.locator(selector);
  await trigger.click();
  await fits(panel);
  await expect(panel).toBeInViewport();
  await snapshot(page, name);
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

// Inline forms may be far below the fold or inside a scrolling task dialog.
async function inline(element: Locator, name: string, align: 'center' | 'end' = 'center') {
  await element.evaluate((el, block) => el.scrollIntoView({ block, behavior: 'instant' }), align);
  await element.page().mouse.move(0, 0);
  await fits(element);
  await expect(element).toHaveScreenshot(name + '.png');
}

async function quickAdd(parent: Locator, name: string) {
  const form = parent.locator('.quick-add');
  await form
    .locator('textarea')
    .fill(
      test.info().project.use.locale === 'pl-PL'
        ? 'Dopasować szybkość animacji do ruchu postaci'
        : 'Match animation speed to character movement',
    );
  await expect(form.locator('.compact-draft.saved')).toBeVisible();
  await inline(form, name);
}

async function resource(
  parent: Locator,
  type: 'links' | 'attachments' | 'dependencies',
  name: string,
) {
  const panel = parent.getByTestId('resource-' + type);
  if (!(await panel.evaluate((el: HTMLDetailsElement) => el.open)))
    await panel.locator('summary').click();
  await expect(panel).toHaveJSProperty('open', true);
  await inline(panel, name);
}

async function backlog(page: Page) {
  await openPage(page, (await projects(page)) + '/backlog');
  await expect(page.getByTestId('item-card')).toHaveCount(4);
  return page.getByTestId('lane-must');
}

test('Backlog actions and adding an item', async ({ page }) => {
  const lane = await backlog(page);
  await popup(
    lane.locator('button:has(+ .item-menu)').first(),
    '.item-menu:popover-open',
    'backlog-actions',
  );
  await quickAdd(lane, 'new-item');
});

test('Backlog filters, display options and adding to scope', async ({ page }) => {
  await backlog(page);
  await popup(
    page.locator('button:has(+ .filter-popover)'),
    '.filter-popover:popover-open',
    'filters',
  );
  await popup(page.locator('.display-trigger'), '.display-popover:popover-open', 'display');
  // The dialog opens before the API returns the number of cards that will be added.
  await popup(
    page.locator('.to-board:enabled').first(),
    '.scope-add-dialog[open]:has(.scope-add-stat.new)',
    'add-scope',
  );
});

async function breakdown(page: Page, title = 'Ranged enemy') {
  await openPage(page, (await projects(page)) + '/breakdown');
  await page.getByTestId('item-nav').getByRole('link').filter({ hasText: title }).click();
  const item = page.locator('.item-page');
  await expect(item.locator('h1')).toContainText(title);
  await expect(item.getByTestId('dependencies').locator('select option')).toHaveCount(4);
  if (title === 'Ranged enemy')
    await expect(item.locator('.item-intro .description-text p')).toBeVisible();
  return item;
}

test('Breakdown task actions, archive confirmation and adding a task', async ({ page }) => {
  const item = await breakdown(page);
  await popup(
    item.locator('button:has(+ .breakdown-task-menu)').first(),
    '.breakdown-task-menu:popover-open',
    'breakdown-actions',
  );
  await popup(
    item.locator('.archive-item-trigger'),
    '.item-archive-dialog[open].has-blockers',
    'archive-item',
  );
  await quickAdd(item.getByTestId('tasks-code'), 'new-breakdown-task');
});

test('Backlog item resources and comment form', async ({ page }) => {
  const item = await breakdown(page);
  await resource(item, 'dependencies', 'dependencies');
  await resource(item, 'links', 'item-links');
  await resource(item, 'attachments', 'item-attachments');
  await inline(item.locator('.comment-composer'), 'item-comment');
});

test('Attachment removal and editing or deleting your own comment', async ({ page }) => {
  // Only this page needs existing editable content. Leave the shared project untouched.
  const me = await page.request.get('/api/me');
  await expect(me).toBeOK();
  const { id, displayName } = await me.json();
  const author = { id, displayName };
  const createdAt = '2026-01-14T09:30:00Z';
  await page.route('**/api/projects/*/backlog/*', async (route) => {
    const response = await route.fetch();
    const item: BacklogItemDetail = await response.json();
    item.comments = [
      {
        id: 'review',
        author,
        body: 'Check target tracking when the player changes direction.',
        kind: 'comment',
        createdAt,
        updatedAt: createdAt,
      },
    ];
    item.attachments = [
      {
        id: 'guide',
        fileName: 'Combat reference.pdf',
        contentType: 'application/pdf',
        sizeBytes: 123456,
        uploadedBy: author,
        createdAt,
        isImage: false,
      },
    ];
    await route.fulfill({ response, json: item });
  });
  const item = await breakdown(page);
  await popup(
    item.getByTestId('attachment').locator('button[aria-haspopup=dialog]'),
    '.attachment-delete-dialog[open]',
    'delete-attachment',
  );
  await item.locator('.comments button.link[aria-label]:not(.delete-comment)').click();
  const editor = item.locator('.edit-composer');
  await inline(editor, 'edit-comment');
  await editor.locator('.edit-actions button[type=button]').click();
  await popup(
    item.locator('button.delete-comment'),
    '.comment-delete-dialog[open]',
    'delete-comment',
  );
});

test('Task category outside the current Workboard', async ({ page }) => {
  const item = await breakdown(page, 'Flying enemy');
  await item.getByRole('link', { name: 'Swoop animation' }).click();
  await popup(
    page.locator('.task-modal .category-trigger'),
    '.category-popover:popover-open',
    'category',
  );
});

async function board(page: Page) {
  await openPage(page, (await projects(page)) + '/board');
  const target = page.getByRole('link', { name: 'Targeting' });
  await expect(target).toBeVisible();
  await expect(page.getByTestId('requests')).toHaveCount(1);
  return target;
}

test('Workboard actions and archive confirmation', async ({ page }) => {
  await board(page);
  const header = page.locator('.board-header');
  await header.locator('button:has(+ .board-actions)').click();
  await fits(header.locator('.board-actions:popover-open'));
  await snapshot(page, 'board-actions');
  await popup(
    header.locator('.board-choice.archive'),
    '.board-archive-dialog[open]',
    'archive-board',
  );
});

test('Workboard column and card actions and new card form', async ({ page }) => {
  await board(page);
  await popup(
    page.locator('button:has(+ .column-actions)').first(),
    '.column-actions:popover-open',
    'column-actions',
  );
  await popup(
    page.locator('.board-task-trigger').first(),
    '.board-task-menu:popover-open',
    'card-actions',
  );
  await page
    .locator('.workboard button.link[aria-label]')
    .filter({ hasText: /New task|Nowe zadanie/ })
    .first()
    .click();
  await inline(page.locator('form.new-card'), 'new-card');
});

test('Workboard history and out-of-scope requests', async ({ page }) => {
  // The actual activity timestamp depends on when the database was seeded.
  await page.route('**/api/projects/*/activity?*', (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          action: 'board.created',
          entityType: 'workboard',
          entityId: 'board',
          entityTitle: 'September production',
          actor: { id: 'director', displayName: 'Dana Director' },
          via: null,
          previous: null,
          next: { name: 'September production' },
          createdAt: '2026-01-14T10:00:00Z',
        },
      ] satisfies ActivityEntry[],
    }),
  );
  await board(page);
  const toggle = page.locator('.timeline-head');
  await toggle.click();
  await expect(page.locator('.timeline-entry')).toBeVisible();
  await inline(page.locator('.board-history'), 'board-history');
  await toggle.click();
  await page.locator('.request-toggle').click();
  await expect(page.locator('.request-empty')).toBeVisible();
  await inline(page.getByTestId('requests'), 'requests');
});

test('Switch language on the Workboard', async ({ page, locale }) => {
  await board(page);
  const next = locale === 'pl-PL' ? 'en' : 'pl';
  await page.locator(`.topbar .language-switch button[lang="${next}"]`).click();
  await expect(page.locator('html')).toHaveAttribute('lang', next);
  await expect(page.locator('a.tab.active')).toHaveText(next === 'pl' ? 'Tablica' : 'Workboard');
  await expect(page.getByRole('link', { name: 'Targeting' })).toBeVisible();
  await snapshot(page, 'switch-language');
});

async function task(page: Page) {
  await (await board(page)).click();
  const dialog = page.getByTestId('task-modal');
  await expect(dialog.locator('.description-text li')).toHaveCount(2);
  await expect(dialog.locator('.launch-move')).toBeVisible();
  return dialog;
}

test('Task assignment, blocking and delete confirmation', async ({ page }) => {
  const dialog = await task(page);
  await popup(dialog.getByTestId('task-assignee'), '.assign-panel:popover-open', 'assignee');
  await popup(
    dialog.locator('button:has(+ .block-popover)'),
    '.block-popover:popover-open',
    'block',
  );
  await popup(dialog.locator('button.delete-task'), '.task-delete-dialog[open]', 'delete-task');
});

test('Task resources, comment form and editor', async ({ page }) => {
  const dialog = await task(page);
  await resource(dialog, 'links', 'task-links');
  await resource(dialog, 'attachments', 'task-attachments');
  await inline(dialog.locator('.comment-composer'), 'task-comment');
  await dialog.locator('.task-actions button.quiet').click();
  const prompt = dialog.getByTestId('prompt-task-description');
  await fits(prompt);
  const lines = await prompt.getByRole('button').evaluate((button) => {
    const text = document.createRange();
    text.selectNodeContents(button);
    return text.getClientRects().length;
  });
  expect(lines, 'Keep the dismiss label on one line').toBe(1);
  // Leave room for the sticky header above this tall form on small screens.
  await inline(dialog.locator('form#task-editor'), 'edit-task', 'end');
});

test('Checklist draft and unsaved changes prompt', async ({ page, locale }) => {
  const dialog = await task(page);
  const entry = dialog.locator('.checklist-entry');
  await entry
    .locator('textarea')
    .fill(
      locale === 'pl-PL'
        ? 'Sprawdzić ruch znacznika po zmianie kierunku biegu przeciwnika'
        : 'Check the marker when the enemy suddenly changes direction',
    );
  await inline(entry, 'checklist');
  await dialog.locator('.modal-close').click();
  await fits(dialog.locator('.task-discard'));
  await snapshot(page, 'unsaved-changes');
});
