import { expect, test } from '@playwright/test';
import { checkRelease, version } from '../smoke/sign-in.ts';

test('smoke waits for a new document before checking the release and reopens it after a reset', async ({
  page,
}) => {
  const events: string[] = [];
  await page.route('/', async (route) => {
    if (events.length) {
      events.push('current');
      await route.continue();
      return;
    }
    events.push('previous');
    await route.fulfill({
      contentType: 'text/html',
      body: '<main><h1>GameWeld</h1><button class="app-version">v0.0.0</button><button data-testid="persona-director">Director</button></main>',
    });
  });

  await checkRelease(page, [0], async (button) => {
    events.push('check');
    await expect(button).toHaveText(version);
    if (events.filter((event) => event === 'check').length === 1) {
      throw new Error('Simulated demo reset');
    }
    await expect(page.getByTestId('persona-director')).toBeVisible();
  });
  expect(events).toEqual(['previous', 'current', 'check', 'current', 'check']);
});
