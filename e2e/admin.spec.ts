import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { teamMember } from './team-member.ts';

test('a narrow administration page shows people and permissions without horizontal scrolling', async ({
  page,
  context,
}) => {
  const email = `layout-${randomUUID()}@example.com`;
  await teamMember(email, { admin: true, context });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/admin');
  const table = page.getByTestId('instance-people');
  const person = table.getByTestId(`person-${email}`);
  await expect(person.getByText(email)).toBeVisible();
  await expect(person.getByText('Admin', { exact: true })).toBeVisible();
  await expect(person.getByText('Create projects')).toBeVisible();
  await expect(person.getByRole('checkbox', { name: /is admin/ })).toBeChecked();
  await expect(person.getByRole('checkbox', { name: /may create projects/ })).toBeDisabled();
  for (const element of [page.locator('html'), table.locator('..'), person]) {
    expect(await element.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
});

// Personas are never admins, so the Administration page is reached as someone of a team.
test('an admin makes teachers Observers of a group’s project, and takes it back', async ({
  page,
  context,
}) => {
  const run = randomUUID().slice(0, 8);
  const teacher = `teacher-${run}@example.com`;
  await teamMember(`admin-${run}@example.com`, { admin: true, context });
  await page.goto('/');
  const created = await page.request.post('/api/projects', { data: { name: `Group ${run}` } });
  expect(created.status()).toBe(201);

  await page.getByTestId('admin-link').click();
  await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible();
  const form = page.getByRole('form', { name: 'Invite' });
  await form.getByLabel('Email').fill(teacher);
  await form.getByLabel('Role').selectOption('observer');
  await expect(form.getByRole('button', { name: 'Invite' })).toBeDisabled();
  await form.getByLabel(`Group ${run}`).check();
  await form.getByRole('button', { name: 'Invite' }).click();
  await expect(form.getByRole('status')).toContainText(`${teacher} is invited`);

  const pending = page.getByTestId('project-invitations').getByRole('row', { name: teacher });
  await expect(pending).toContainText(`Group ${run}`);
  await expect(pending).toContainText('Observer');
  await pending.getByRole('button', { name: 'Cancel invitation' }).click();
  await expect(page.getByTestId('project-invitations').getByText(teacher)).toHaveCount(0);

  // A teacher who has signed in before observes at once, and can be taken off the project.
  const known = `known-${run}@example.com`;
  await teamMember(known, {});
  await form.getByLabel('Email').fill(known);
  await form.getByLabel(`Group ${run}`).check();
  await form.getByRole('button', { name: 'Invite' }).click();
  await expect(form.getByRole('status')).toContainText(`${known} has it now`);
  const row = page.getByTestId(`person-${known}`);
  const membership = row.getByRole('listitem').filter({ hasText: `Group ${run}` });
  await expect(membership.getByText('Observer', { exact: true })).toBeVisible();
  await row.getByRole('button', { name: `Stop known-${run} observing Group ${run}` }).click();
  await expect(row).not.toContainText(`Group ${run}`);
});
