import { setTimeout as wait } from 'node:timers/promises';
import { expect, test, type Locator, type Page } from '@playwright/test';
import manifest from '../package.json' with { type: 'json' };

// CI checks out the same commit that supplied the image, including the version bump.
export const version = `v${manifest.version}`;

// The API shares the browser's cookies. A rejected sign-out leaves the session active,
// so finish cleanup before the next attempt looks for the anonymous sign-in screen.
export async function signOut(page: Page, delay: (ms: number) => Promise<void> = wait) {
  const endSession = () => page.request.post('/api/auth/sign-out', { timeout: 5_000 });
  let response = await endSession();
  const seconds = Number(response.headers()['retry-after']);
  if ([429, 503].includes(response.status()) && seconds > 0 && seconds <= 60) {
    console.info(`[smoke] Sign-out HTTP ${response.status()}, retrying in ${seconds}s`);
    await delay(seconds * 1000);
    response = await endSession();
  }
  expect(response.status()).toBe(204);
}

// Keep the short rollout polls separate from retries that create real demo sessions.
export async function checkRelease(
  page: Page,
  scenarioIntervals: number[],
  check: (button: Locator) => Promise<void>,
) {
  const main = page.getByRole('main');
  const button = main.locator('button.app-version');
  const log = (message: string) => console.info(`[smoke] ${test.info().title} — ${message}`);
  const start = performance.now();
  const elapsed = () => Math.round(performance.now() - start);
  const budget = 120_000;
  let loads = 0;
  async function open() {
    loads++;
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    if (response?.status() !== 200) log(`Sign-in page HTTP ${response?.status()}`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL('/');
    await expect(
      main.getByRole('heading', { level: 1, name: 'GameWeld', exact: true }),
    ).toBeVisible();
    await expect(button).toBeVisible();
    await expect(button).toBeInViewport();
    // The number is compiled into the bundle. Only a new document can change it.
    const displayed = (await button.innerText()).trim();
    if (displayed !== version) log('Waiting for rollout, version mismatch');
    expect(displayed).toBe(version);

    // Login options only appear once the app has loaded its providers from the API.
    await expect(main.getByTestId(/^(persona-|sign-in-)/).first()).toBeVisible();
  }
  await expect(open).toPass({ timeout: budget, intervals: [1_000, 2_000, 2_000, 3_000, 5_000] });
  log(`Ready in ${elapsed()}ms after ${loads} page load${loads === 1 ? '' : 's'}`);

  // Use the page we just verified. A reset during a scenario requires a fresh session.
  let attempts = 0;
  await expect(async () => {
    attempts++;
    if (attempts > 1) {
      log(`Retrying scenario after ${elapsed()}ms (attempt ${attempts})`);
      await open();
    }
    await check(button);
  }).toPass({ timeout: Math.max(1, budget - elapsed()), intervals: scenarioIntervals });
}
