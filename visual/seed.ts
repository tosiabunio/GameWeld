import { chromium, expect, type FullConfig } from '@playwright/test';
import type { BoardView, Label } from '@gameweld/domain';
import { signIn } from '../e2e/helpers.ts';
import { teamMember } from '../e2e/team-member.ts';

// All variants read the same freshly seeded project. No test saves edits to it.
export default async function seed(config: FullConfig) {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ baseURL: config.projects[0]!.use.baseURL! });
    await signIn(page, 'director');
    const project = await page.getByRole('link', { name: 'Demo project' }).getAttribute('href');
    if (!project?.match(/^\/projects\/[^/?#]+$/)) throw new Error('Missing Demo project link');
    const api = '/api' + project;
    const response = await page.request.get(api + '/board');
    await expect(response).toBeOK();
    const board: BoardView = await response.json();
    const task = Object.values(board.cards)
      .flat()
      .find((card) => card.title === 'Targeting')!;
    const labelIds: string[] = [];
    for (const [name, color] of [
      ['Accessibility', 'teal'],
      ['Console', 'blue'],
      ['Needs art', 'purple'],
      ['Performance', 'orange'],
    ] as const) {
      const response = await page.request.post(api + '/labels', { data: { name, color } });
      await expect(response).toBeOK();
      const labels: Label[] = await response.json();
      if (name === 'Console' || name === 'Performance') {
        labelIds.push(labels.find((label) => label.name === name)!.id);
      }
    }
    const taskUrl = api + '/tasks/' + task.id;
    const description = 'Check the target.\n\n- [x] In sight\n- [ ] In range';
    const updated = await page.request.patch(taskUrl, {
      data: {
        version: task.version,
        labelIds,
        description,
      },
    });
    await expect(updated).toBeOK();
    // Verify the same read path the browser variants use before starting any of them.
    const saved = await page.request.get(taskUrl);
    await expect(saved).toBeOK();
    expect(await saved.json()).toMatchObject({
      description,
      labels: expect.arrayContaining(labelIds.map((id) => expect.objectContaining({ id }))),
    });
    await page.context().storageState({ path: 'test-results/director.json' });

    const admin = await browser.newContext();
    await teamMember('layout-admin@example.com', { admin: true, context: admin });
    await teamMember('long-name-for-layout@example.com', {});
    await admin.storageState({ path: 'test-results/admin.json' });
    // Playwright passes global setup's environment to each isolated worker.
    process.env.VISUAL_DEMO_PATH = project;
  } finally {
    await browser.close();
  }
}
