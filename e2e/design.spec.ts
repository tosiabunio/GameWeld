import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('production views use the window width and only collapse columns on request', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await signIn(page, 'director');
  await page.getByRole('link', { name: 'New project' }).click();
  await page.getByLabel('Project name', { exact: true }).fill('Design review layout');
  await page.getByRole('button', { name: 'Create project' }).click();
  await page.getByRole('link', { name: 'Backlog', exact: true }).click();
  const lanes = page.locator('.lanes > .lane');
  await expect(lanes).toHaveCount(6);
  await expect(page.locator('.lane.collapsed')).toHaveCount(0);
  const layout = await page.evaluate(() => {
    const nav = document.querySelector('.tabs')!.getBoundingClientRect();
    const main = document.querySelector('main')!.getBoundingClientRect();
    const tops = [...document.querySelectorAll('.lanes > .lane')].map(
      (lane) => lane.getBoundingClientRect().top,
    );
    return { center: nav.x + nav.width / 2, width: main.width, rows: new Set(tops).size };
  });
  expect(layout.center).toBeCloseTo(960, 0);
  expect(layout.width).toBe(1920);
  expect(layout.rows).toBe(1);

  // The head of each section is one line: the title, its figures, and the controls. The work
  // gets the height.
  const headHeight = () =>
    page.evaluate(() => document.querySelector('.section-head')!.getBoundingClientRect().height);
  expect(await headHeight()).toBeLessThan(50);
  const projectId = page.url().match(/projects\/([0-9a-f-]+)/)![1];
  await page.request.post(`/api/projects/${projectId}/boards`, { data: { name: 'Sprint 1' } });
  await page.getByRole('link', { name: 'Workboard', exact: true }).click();
  await expect(page.getByTestId('board-counts')).toBeVisible();
  expect(await headHeight()).toBeLessThan(50);
  for (const [section, testId] of [
    ['My tasks', 'my-tasks'],
    ['Overview', 'overview'],
  ] as const) {
    await page.getByRole('link', { name: section, exact: true }).click();
    await expect(page.getByTestId(testId)).toBeVisible();
    expect(await headHeight()).toBeLessThan(50);
  }
  await page.getByRole('link', { name: 'Backlog', exact: true }).click();

  // Lanes, and so their cards, keep to a range of widths: on a very wide window they stop
  // growing, stay on the left, and leave the rest of the row empty.
  await expect(lanes).toHaveCount(6);
  const laneWidths = () =>
    lanes.evaluateAll((all) => all.map((lane) => lane.getBoundingClientRect().width));
  for (const width of await laneWidths()) expect(width).toBeGreaterThan(248);
  await page.setViewportSize({ width: 2800, height: 1080 });
  for (const width of await laneWidths()) expect(width).toBeCloseTo(340, 0);
  const lastLane = (await lanes.last().boundingBox())!;
  expect(lastLane.x + lastLane.width).toBeLessThan(2200);
  await page.setViewportSize({ width: 1920, height: 1080 });

  const must = page.getByTestId('lane-must');
  await must.getByLabel('New item in Must Have').fill('Flight behavior');
  await must.getByRole('button', { name: 'Add', exact: true }).click();
  await must.getByRole('link', { name: 'Flight behavior', exact: true }).click();
  // The backlog list is a column on the left of the item, not a strip above it.
  // Compare both columns in the same frame at the top, before sticky positioning applies.
  await expect(page.getByRole('heading', { name: 'Flight behavior' })).toBeVisible();
  const [list, item] = await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: 'instant' });
    const measure = (selector: string) => {
      const { x, y, width } = document.querySelector(selector)!.getBoundingClientRect();
      return { x, y, width };
    };
    return [measure('.item-nav'), measure('.breakdown-main')] as const;
  });
  expect(list.x + list.width).toBeLessThanOrEqual(item.x);
  expect(Math.abs(list.y - item.y)).toBeLessThan(4);
  const code = page.getByTestId('tasks-code');
  await code.getByLabel('New Code task').fill('Steering');
  await code.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(code.getByTestId('task-row')).toHaveCount(1);
  const groups = page.locator('.task-group');
  expect(
    await groups.evaluateAll(
      (elements) => new Set(elements.map((element) => element.getBoundingClientRect().top)).size,
    ),
  ).toBe(1);
  expect((await groups.first().boundingBox())!.y).toBeLessThan(500);
  await expect(page.locator('.task-group.collapsed')).toHaveCount(0);
  await page.getByRole('button', { name: 'Collapse Assets tasks', exact: true }).click();
  await expect(page.locator('.task-group.collapsed')).toHaveCount(1);
  await page.reload();
  await expect(
    page.getByRole('button', { name: 'Expand Assets tasks', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Expand Assets tasks', exact: true }).click();
  const avatar = code.getByTestId('card-assignee');
  await avatar.click();
  await page.getByRole('menuitemradio', { name: 'Dana Director' }).click();
  await expect(avatar).toHaveAccessibleName('Assignee of Steering: Dana Director');
  await page.reload();
  await expect(avatar).toHaveAccessibleName('Assignee of Steering: Dana Director');

  await page.getByRole('link', { name: 'Backlog', exact: true }).click();
  await page.getByRole('button', { name: 'Flight behavior actions', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.action-popover:popover-open')).toHaveCount(0);
  await page.getByLabel('Visible column').selectOption('done');
  await expect(page.getByLabel('Visible column')).toHaveValue('done');
  await expect(page.getByTestId('lane-done')).toBeInViewport();
  // The strip is as tall as the lane in view, not as the taller Must Have lane beside it.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const bottom = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect().bottom;
        return bottom('.lanes') - bottom('[data-testid="lane-done"]');
      }),
    )
    .toBeLessThan(24);
  // On a phone the figures take a second line under the title and the controls.
  expect(await headHeight()).toBeLessThan(90);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  }

  // Between phone and desktop, lanes that do not fit are announced and reachable without a drag.
  await page.setViewportSize({ width: 820, height: 1000 });
  await page.getByRole('button', { name: /^Show earlier columns, \d hidden$/ }).click();
  await expect(page.getByRole('button', { name: /^Show later columns, \d hidden$/ })).toBeVisible();
});
