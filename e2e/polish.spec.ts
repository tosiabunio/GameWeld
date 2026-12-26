import { expect, test } from '@playwright/test';

// A browser that asks for Polish gets the interface in Polish, without being told to.
test.use({ locale: 'pl-PL' });

test('a guest can override the browser language before signing in with a provider', async ({
  page,
}) => {
  await page.route('**/api/auth/providers', (route) =>
    route.fulfill({
      json: { oidc: [{ id: 'google', label: 'Google' }], mock: { enabled: false, personas: [] } },
    }),
  );
  await page.goto('/?auth_error=not_invited&email=guest%40example.com');
  await expect(page.getByTestId('sign-in-google')).toHaveText('Zaloguj się przez Google');
  await expect(page.getByRole('alert')).toContainText('guest@example.com nie ma zaproszenia');
  await page.locator('summary').click();
  await page.getByLabel('Kod potwierdzający adres e-mail', { exact: true }).fill('draft');
  const original = await page.evaluateHandle(() => document);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByTestId('sign-in-google')).toHaveText('Sign in with Google');
  await expect(page.getByRole('alert')).toContainText('guest@example.com has not been invited');
  const code = page.getByLabel('Mailbox confirmation code', { exact: true });
  await expect(code).toBeVisible();
  await expect(code).toHaveValue('draft');
  expect(await original.evaluate((doc) => doc === document)).toBe(true);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: /Changelog/ }).click();
  await expect(page.getByRole('dialog', { name: 'Changelog' }).locator('h3').first()).toBeVisible();
  await expect(page).toHaveURL(/\/$/);
});

test('the interface is in Polish for a Polish browser, and English again on request', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await page.getByTestId('persona-director').click();
  await expect(page.getByTestId('profile-trigger')).toBeVisible();
  await page.getByRole('link', { name: 'Demo project' }).click();

  // The sections carry their Polish names; the project's own data stays as it was written.
  const tabs = page.getByRole('navigation').getByRole('link');
  await expect(tabs.filter({ hasText: 'Podział' })).toBeVisible();
  await expect(tabs.filter({ hasText: 'Tablica' })).toBeVisible();
  await expect(page.getByTestId('lane-must')).toContainText('Must Have');
  await expect(page.getByTestId('lane-must')).toContainText('Ranged enemy');
  // "0 of 3 tasks" takes the genitive in Polish, as the fraction reads aloud.
  await expect(page.getByTestId('lane-must').getByTestId('item-card').first()).toContainText(
    '0/3 zadań',
  );
  // No English is left in the places everyone sees first.
  await expect(page.getByTestId('backlog')).not.toContainText('No tasks yet');
  await expect(page.getByTestId('backlog')).not.toContainText('No cards yet');

  await tabs.filter({ hasText: 'Tablica' }).click();
  await expect(page.getByTestId('board-counts')).toContainText('w zakresie');
  await page
    .getByTestId('item-card')
    .first()
    .click({ position: { x: 6, y: 6 } });
  const task = page.getByTestId('task-modal');
  await expect(task).toContainText('Lista kontrolna');
  await expect(task).toContainText('Komentarze');
  await expect(task).not.toContainText('Checklist');
  await page.keyboard.press('Escape');

  // Switching updates the profile and the existing Workboard underneath it.
  await page.getByTestId('profile-trigger').click();
  const profile = page.getByRole('dialog', { name: 'Twój profil' });
  const opened = await profile.elementHandle();
  const board = await page.getByTestId('board-counts').elementHandle();
  await profile.locator('.token-form input').fill('Unfinished name');
  await profile.locator('input[type=file]').setInputFiles({
    name: 'not-an-image.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('text'),
  });
  await expect(profile.getByRole('alert')).toContainText('Wybierz obraz');
  await profile.getByRole('button', { name: 'English' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const english = page.getByRole('dialog', { name: 'Your profile' });
  await expect(english.getByRole('button', { name: 'English' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(english.getByRole('alert')).toContainText('Choose a PNG');
  await expect(english.locator('.token-form input')).toHaveValue('Unfinished name');
  expect(await opened.evaluate((el) => el.isConnected && el.matches('dialog[open]'))).toBe(true);
  expect(await board.evaluate((el) => el.isConnected)).toBe(true);
  await expect(page.getByTestId('board-counts')).toContainText('in scope');
  await english.getByRole('button', { name: 'Close profile' }).click();
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Breakdown' })).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('board-counts')).toContainText('in scope');
});

test('switching back and forth keeps unsaved cards and translates cached lane labels', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('persona-director').click();
  await page.getByRole('link', { name: 'Demo project' }).click();
  const draft = page.getByTestId('lane-must').locator('.add-item').getByRole('textbox');
  await draft.fill('Draft in progress');
  const done = page.getByTestId('lane-done').locator('h3');
  await expect(done).toContainText('Gotowe');
  const before = page.url();
  await page.getByTestId('profile-trigger').click();
  const language = page.getByRole('dialog').getByRole('navigation', { name: /Language|Język/ });
  await language.getByRole('button', { name: 'English' }).click();
  await expect(done).toContainText('Done');
  await expect(draft).toHaveAttribute('placeholder', 'New item');
  await expect(draft).toHaveValue('Draft in progress');
  await language.getByRole('button', { name: 'Polski' }).click();
  await expect(done).toContainText('Gotowe');
  await page.keyboard.press('Escape');
  await expect(draft).toHaveAttribute('placeholder', 'Nowy element');
  await expect(draft).toHaveValue('Draft in progress');
  await expect(page).toHaveURL(before);
});

test('the open page can change language even when browser storage is blocked', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Denied', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
  const original = await page.evaluateHandle(() => document);
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in as' })).toBeVisible();
  await page.getByRole('button', { name: 'Automatic (browser language)' }).click();
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
  await page.getByRole('button', { name: 'Polski' }).click();
  await expect(page.getByRole('button', { name: /^Auto/ })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByRole('heading', { name: 'Zaloguj się jako' })).toBeVisible();
  expect(await original.evaluate((doc) => doc === document)).toBe(true);
});
