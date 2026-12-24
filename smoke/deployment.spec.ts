import { expect, test } from '@playwright/test';
import manifest from '../package.json' with { type: 'json' };

// CI checks out the same commit that supplied the image, including the version bump.
const version = `v${manifest.version}`;

test(`gameweld.eu loads the sign-in page and shows ${version}`, async ({ page }) => {
  const main = page.getByRole('main');
  const button = main.locator('button.app-version');

  // Dokploy can still serve the previous build while the new container starts.
  // Navigate again on each attempt so an old document can never satisfy a new release.
  await expect(async () => {
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);
    await expect(page).toHaveURL('/');
    await expect(
      main.getByRole('heading', { level: 1, name: 'GameWeld', exact: true }),
    ).toBeVisible();
    await expect(button).toBeVisible();
    await expect(button).toBeInViewport();
    await expect(button).toHaveText(version, { useInnerText: true });

    // Login options only appear once the app has loaded its providers from the API.
    await expect(main.getByTestId(/^(persona-|sign-in-)/).first()).toBeVisible();
  }).toPass({ timeout: 120_000, intervals: [3_000, 5_000, 10_000] });
});
