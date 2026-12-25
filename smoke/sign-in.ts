import { setTimeout as wait } from 'node:timers/promises';
import { expect, type Page } from '@playwright/test';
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
    await delay(seconds * 1000);
    response = await endSession();
  }
  expect(response.status()).toBe(204);
}

export async function openSignIn(page: Page) {
  const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);
  await expect(page).toHaveURL('/');
  const main = page.getByRole('main');
  await expect(
    main.getByRole('heading', { level: 1, name: 'GameWeld', exact: true }),
  ).toBeVisible();
  const button = main.locator('button.app-version');
  await expect(button).toBeVisible();
  await expect(button).toBeInViewport();
  await expect(button).toHaveText(version, { useInnerText: true });

  // Login options only appear once the app has loaded its providers from the API.
  await expect(main.getByTestId(/^(persona-|sign-in-)/).first()).toBeVisible();
  return button;
}
