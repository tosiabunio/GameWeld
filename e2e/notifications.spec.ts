import { expect, test, type Locator } from '@playwright/test';
import { closeTask, signIn, switchPersona, taskModal } from './helpers.ts';

test('the bell tells a member what concerns them and shows a Director what waits for a decision', async ({
  page,
}) => {
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Bell project');
  await page.getByRole('button', { name: 'Create project' }).click();
  const member = page.getByRole('form', { name: 'Add member' });
  await member.getByLabel('Email').fill('developer@gameweld.local');
  await member.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByTestId('member-developer@gameweld.local')).toBeVisible();
  await page.getByRole('link', { name: 'Backlog', exact: true }).click();
  const must = page.getByTestId('lane-must');
  await must.getByLabel('New item in Must Have').fill('Boss fight');
  await must.getByRole('button', { name: 'Add', exact: true }).click();
  await must.getByRole('link', { name: 'Boss fight', exact: true }).click();
  const code = page.getByTestId('tasks-code');
  await code.getByLabel('New Code task').fill('Phase two');
  await code.getByRole('button', { name: 'Add' }).click();
  await code.getByTestId('card-assignee').click();
  await page
    .getByRole('menu', { name: 'Assign Phase two' })
    .getByRole('menuitemradio', { name: 'Devin Developer' })
    .click();
  await expect(code.getByTestId('card-assignee')).toHaveAccessibleName(
    'Assignee of Phase two: Devin Developer',
  );

  // The Developer hears that the task is theirs. Opening the notification opens the task and
  // counts it as read.
  await switchPersona(page, 'developer');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  const panel = page.getByTestId('notifications');
  const project = (name: string) => panel.getByRole('link').filter({ hasText: name });
  await bell.click();
  const assigned = project('Bell project').filter({ hasText: 'assigned' });
  await expect(assigned).toContainText('Dana Director assigned Phase two to you');
  await expect(panel.locator('li.unread').filter({ hasText: 'Bell project' })).toHaveCount(1);
  // Marking read is optimistic. Verify the write before navigating away or closing the panel.
  async function markRead(button: Locator) {
    const [response] = await Promise.all([
      page.waitForResponse('**/api/notifications/read'),
      button.click(),
    ]);
    expect(response.status()).toBe(204);
  }
  await markRead(assigned);
  await expect(taskModal(page).getByRole('heading', { name: 'Phase two' })).toBeVisible();
  await expect(panel).toBeHidden();
  // Finishing the item's only task, from its window, makes the item ready for review.
  await taskModal(page).getByRole('button', { name: 'Mark complete' }).click();
  await expect(
    taskModal(page)
      .locator('.badge.done')
      .filter({ hasText: /^Complete$/ }),
  ).toBeVisible();
  await expect(taskModal(page).getByRole('button', { name: 'Mark complete' })).toHaveCount(0);
  await closeTask(page);
  await bell.click();
  await expect(assigned).toBeVisible();
  await expect(panel.locator('li.unread').filter({ hasText: 'Bell project' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  // The Director finds it waiting, above the notification that says the same once.
  await switchPersona(page, 'director');
  await expect(page.getByTestId('notification-count')).toBeVisible();
  await bell.click();
  const waiting = panel.getByRole('region', { name: 'Waiting for you' });
  await expect(waiting.getByRole('link').filter({ hasText: 'Bell project' })).toContainText(
    'Boss fight is ready for review',
  );
  await markRead(page.getByRole('button', { name: 'Mark all read' }));
  await expect(panel.locator('li.unread')).toHaveCount(0);
  // Read or not, it goes on waiting until someone decides; the way there is one click.
  await waiting.getByRole('link').filter({ hasText: 'Bell project' }).click();
  await expect(page.getByRole('heading', { name: 'Boss fight', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Accept as Done' }).click();
  await page.getByRole('button', { name: 'Confirm acceptance' }).click();
  await expect(page.getByTestId('accepted')).toBeVisible();
  await bell.click();
  await expect(project('Bell project').first()).toBeVisible();
  await expect(waiting.getByRole('link').filter({ hasText: 'Bell project' })).toHaveCount(0);
});

test.describe('notification timestamps', () => {
  test.use({ timezoneId: 'America/New_York' });

  test('elapsed time spans the repeated hour and older dates use local time', async ({ page }) => {
    const now = '2026-11-01T06:30:00Z';
    await page.clock.setFixedTime(new Date(now));
    const timestamps = [
      now,
      '2026-11-01T06:25:00Z',
      '2026-11-01T05:30:00Z', // Both 05:30 and 06:30 UTC are 01:30 in New York.
      '2026-10-31T02:00:00Z', // Still October 30 locally.
    ];
    await page.route('**/api/notifications', (route) =>
      route.fulfill({
        json: {
          unread: 0,
          waiting: [],
          notifications: timestamps.map((createdAt, i) => ({
            id: String(i),
            kind: 'task.assigned',
            project: { id: 'calendar', name: 'Calendar' },
            actor: null,
            via: null,
            task: { id: String(i), title: 'Review' },
            item: null,
            detail: '',
            createdAt,
            read: true,
          })),
        },
      }),
    );
    await signIn(page, 'director');
    await page.getByRole('button', { name: /^Notifications/ }).click();
    await expect(page.getByTestId('notifications').locator('.notification-meta')).toHaveText([
      'Calendar · just now',
      'Calendar · 5 min ago',
      'Calendar · 1 h ago',
      'Calendar · 10/30/2026',
    ]);
  });
});
