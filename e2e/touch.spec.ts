import { expect, test, type CDPSession, type Locator } from '@playwright/test';
import { saveMove, signIn, taskModal } from './helpers.ts';

test.use({ hasTouch: true });

const centre = async (card: Locator) => {
  const box = (await card.boundingBox())!;
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
};

type Point = { x: number; y: number };

// Keep native input in Chromium. Playwright's cross-browser touchscreen only supports taps,
// so send the full TouchEvent sequence to the original card in Firefox and WebKit.
async function startTouch(card: Locator, from: Point, cdp: CDPSession | null) {
  let position = from;
  async function send(type: 'touchStart' | 'touchMove' | 'touchEnd') {
    const ended = type === 'touchEnd';
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: ended ? [] : [position] });
      return;
    }
    const point = { identifier: 1, clientX: position.x, clientY: position.y };
    const touches = ended ? [] : [point];
    await card.dispatchEvent(type.toLowerCase(), {
      touches,
      targetTouches: touches,
      changedTouches: [point],
    });
  }
  await send('touchStart');
  return {
    move(to: Point) {
      position = to;
      return send('touchMove');
    },
    end: () => send('touchEnd'),
  };
}

test('on a phone a swipe over cards is left to scrolling, a hold picks a card up, and a tap opens it', async ({
  page,
  browserName,
}) => {
  await signIn(page, 'director');
  // A project with enough of the viewer's tasks to fill more than a phone's screen.
  const project = await (
    await page.request.post('/api/projects', { data: { name: 'Touch project' } })
  ).json();
  const me = await (await page.request.get('/api/me')).json();
  const base = `/api/projects/${project.id}`;
  const item = await (
    await page.request.post(`${base}/backlog`, { data: { title: 'Boss fight', category: 'must' } })
  ).json();
  for (const title of ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'])
    await page.request.post(`${base}/backlog/${item.id}/tasks`, {
      data: { title, category: 'code', assigneeId: me.id },
    });

  await page.setViewportSize({ width: 390, height: 640 });
  await page.goto(`/projects/${project.id}/my-tasks`);
  const cards = page.getByTestId('my-task-card');
  await expect(cards).toHaveCount(8);
  await expect(cards.first()).toHaveClass(/draggable/);
  const cdp = browserName === 'chromium' ? await page.context().newCDPSession(page) : null;

  // A finger moving over the cards scrolls the page: the browser decides that from the card's
  // touch-action, which used to be "none", so the cards swallowed every touch. (Whether a
  // synthesized swipe then scrolls depends on the platform's input pipeline, so the test holds
  // to what the browser is told.)
  expect(await cards.first().evaluate((card) => getComputedStyle(card).touchAction)).toBe(
    'manipulation',
  );
  // A quick swipe, shorter than the hold, picks nothing up and opens nothing.
  // The taller project header can push the third card below the fold on small screens.
  const showDragTargets = async () => {
    await cards.nth(2).evaluate((card) => {
      // Leave space below the card for subpixel scroll rounding in WebKit.
      const offset = card.getBoundingClientRect().bottom - window.innerHeight + 12;
      if (offset > 0) window.scrollBy({ top: offset, behavior: 'instant' });
    });
    await expect(cards.first()).toBeInViewport({ ratio: 1 });
    await expect(cards.nth(2)).toBeInViewport({ ratio: 1 });
  };
  await showDragTargets();
  const swipeFrom = await centre(cards.nth(2));
  const swipe = await startTouch(cards.nth(2), swipeFrom, cdp);
  for (let step = 1; step <= 5; step++)
    await swipe.move({ x: swipeFrom.x, y: swipeFrom.y - step * 30 });
  await swipe.end();
  await expect(cards).toHaveText([/One/, /Two/, /Three/, /Four/, /Five/, /Six/, /Seven/, /Eight/]);
  await expect(taskModal(page)).toHaveCount(0);
  // Start the hold in a fresh document so native swipe momentum cannot move its target.
  await page.goto(`/projects/${project.id}/my-tasks`);
  await expect(cards).toHaveCount(8);
  await showDragTargets();

  // A short hold picks the card up; carried down over the cards below, it leaves the first
  // place. The test waits for the page, not the clock: the finger moves only once the card is
  // picked up (a move before the hold registers cancels it), each step waits for a frame as a
  // finger would give the page, and it lifts once the card below has made room. How far down
  // the card lands depends on how fast the machine measures, so only the move is asserted.
  const frame = () =>
    page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
  const from = await centre(cards.nth(0));
  const to = await centre(cards.nth(2));
  const drag = await startTouch(cards.first(), from, cdp);
  await expect(cards.first()).toHaveClass(/\bdragging\b/, { timeout: 15_000 });
  for (let step = 1; step <= 8; step++) {
    await drag.move({
      x: from.x,
      y: Math.round(from.y + ((to.y - from.y) * step) / 8),
    });
    await frame();
  }
  await expect
    .poll(
      () => cards.nth(1).evaluate((card) => new DOMMatrix(getComputedStyle(card).transform).m42),
      { timeout: 15_000 },
    )
    .toBeLessThan(0);
  await saveMove(page, drag.end);
  await expect(cards.first()).toContainText('Two');
  await expect(cards.filter({ hasText: 'One' })).toHaveCount(1);
  await expect(cards).toHaveCount(8);
  await expect(taskModal(page)).toHaveCount(0);
  // The order is the server's by now: a reload keeps it.
  await page.reload();
  await expect(cards.first()).toContainText('Two');

  // A tap is still a tap. The card is found by its name: how far down the carried card landed
  // decides which card is fourth, and on a slow machine "One" can be.
  await cards
    .filter({ has: page.getByRole('link', { name: 'Six', exact: true }) })
    .tap({ position: { x: 20, y: 12 } });
  await expect(taskModal(page).getByRole('heading', { name: 'Six' })).toBeVisible();
});
