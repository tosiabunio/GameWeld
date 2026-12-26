import { expect, test } from '@playwright/test';
import {
  activateFromBacklog,
  createWorkboard,
  openLivePage,
  signIn,
  taskModal,
} from './helpers.ts';

test('what one member does shows up for another without a reload', async ({ browser }) => {
  const directorContext = await browser.newContext();
  const developerContext = await browser.newContext();
  const director = await directorContext.newPage();
  const developer = await developerContext.newPage();
  try {
    await signIn(director, 'director');
    await director.getByRole('link', { name: 'New project' }).click();
    await director.getByLabel('Project name', { exact: true }).fill('Live project');
    await director.getByRole('button', { name: 'Create project' }).click();
    const member = director.getByRole('form', { name: 'Add member' });
    // WebKit can lose the input if the datalist is populated during fill in the background tab.
    const email = 'developer@gameweld.local';
    await expect(member.locator(`#known-users option[value="${email}"]`)).toBeAttached();
    const input = member.getByLabel('Email');
    await input.fill(email);
    await expect(input).toHaveValue(email);
    await member.getByRole('button', { name: 'Add member' }).click();
    await expect(director.getByTestId('member-' + email)).toBeVisible();
    await director.getByRole('link', { name: 'Backlog', exact: true }).click();
    const must = director.getByTestId('lane-must');
    await must.getByLabel('New item in Must Have').fill('Boss fight');
    await must.getByRole('button', { name: 'Add', exact: true }).click();
    await must.getByRole('link', { name: 'Boss fight', exact: true }).click();
    const code = director.getByTestId('tasks-code');
    await code.getByLabel('New Code task').fill('Phase one');
    await code.getByRole('button', { name: 'Add' }).click();
    await expect(code.getByTestId('task-row')).toHaveCount(1);
    await director.getByRole('link', { name: 'Workboard' }).click();
    await createWorkboard(director, 'Sprint 1');
    await activateFromBacklog(director, 'Boss fight');
    const board = director.url();

    // The Developer opens the same board and then only watches.
    await signIn(developer, 'developer');
    await openLivePage(developer, board);
    const theirCards = developer.getByTestId('workboard').getByTestId('item-card');
    await expect(theirCards).toHaveText([/Phase one/]);
    const watching = await developer.evaluate(() => performance.timeOrigin);

    // A card the Director adds appears on the Developer's board.
    // The Director's form loads extra parent choices as it opens. Wait for the
    // resulting form before typing in the background tab.
    const [parents] = await Promise.all([
      director.waitForResponse('**/api/projects/*/backlog'),
      director
        .getByRole('region', { name: 'To Do · Code' })
        .getByRole('button', { name: 'New Code task' })
        .click(),
    ]);
    expect(parents.ok()).toBe(true);
    await parents.body();
    const form = director.getByRole('form', { name: 'New Code task' });
    await expect(form.getByLabel('Parent backlog item')).toHaveValue(/.+/);
    await form.getByLabel('Title').fill('Phase two');
    await expect(form.getByLabel('Title')).toHaveValue('Phase two');
    await form.getByRole('button', { name: 'Add to board' }).click();
    await expect(theirCards).toHaveText([/Phase one/, /Phase two/]);

    // So does a rename made in a task's window, even while the Developer has that window open.
    await theirCards.filter({ hasText: 'Phase two' }).click({ position: { x: 6, y: 6 } });
    await expect(taskModal(developer).getByRole('heading', { name: 'Phase two' })).toBeVisible();
    await director
      .getByTestId('item-card')
      .filter({ hasText: 'Phase two' })
      .click({ position: { x: 6, y: 6 } });
    await taskModal(director).getByRole('button', { name: 'Edit task' }).click();
    await taskModal(director).getByLabel('Title').fill('Phase two, enraged');
    await taskModal(director).getByRole('button', { name: 'Save' }).click();
    await expect(
      taskModal(developer).getByRole('heading', { name: 'Phase two, enraged' }),
    ).toBeVisible();

    // A task given to the Developer rings their bell at once. Earlier tests may have left this
    // persona notifications of their own, so the count is compared with what it was.
    const count = developer.getByTestId('notification-count');
    const summary = await developer.request.get('/api/notifications');
    await expect(summary).toBeOK();
    const { waiting, unread } = await summary.json();
    const before = waiting.length + unread;
    if (before) await expect(count).toHaveText(String(before));
    else await expect(count).toHaveCount(0);
    await taskModal(director).getByTestId('task-assignee').click();
    await taskModal(director).getByRole('menuitemradio', { name: 'Devin Developer' }).click();
    await expect(count).toHaveText(String(before + 1));
    await taskModal(developer).getByRole('button', { name: 'Close task' }).click();
    await expect(theirCards.filter({ hasText: 'Phase two, enraged' })).toBeVisible();
    // None of it took a reload of the Developer's page.
    expect(await developer.evaluate(() => performance.timeOrigin)).toBe(watching);
  } finally {
    await directorContext.close();
    await developerContext.close();
  }
});
