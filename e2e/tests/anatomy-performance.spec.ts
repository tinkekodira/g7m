import { expect, test } from '@playwright/test';
import { createUser } from './support/backend.js';
import { openTab, signIn, waitForCatalogue } from './support/app.js';

/**
 * The 3D body's cost, where it used to be paid. ADR-0199.
 *
 * Neither of these is visible in a screenshot — the body looks the same either
 * way — which is why they are tests rather than something to eyeball.
 */

test.use({ deviceScaleFactor: 1, reducedMotion: 'reduce' });

/**
 * The first screen with the body on it used to fetch three.js only when it
 * opened. Now it is fetched in the background while Home is on screen, so the
 * request has gone out before anybody taps Learn.
 *
 * On CI there is no sculpted model, so this is about the viewer's code and the
 * manifest that says which model there is; with a model installed, its file
 * follows the manifest in the same warm-up.
 */
test('the body is loaded in the background while Home is on screen', async ({ page }) => {
  const user = await createUser('warm-body', { onboarded: true });

  const viewer = page.waitForRequest(/AnatomyViewer-[^/]*\.js/, { timeout: 30_000 });
  const manifest = page.waitForRequest(/anatomy\/manifest\.json/, { timeout: 30_000 });

  await signIn(page, user);
  await expect(page.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');

  await viewer;
  await manifest;
  // Still on Home: nothing here opened a screen with the body on it.
  await expect(page.getByRole('link', { name: 'Home' })).toHaveAttribute('aria-current', 'page');
});

/**
 * The contact shadow under the feet is drawn by rendering the body a second
 * time into a texture. Drawn every frame, that doubled the cost of turning
 * the figure; drawn once, a turn draws only the picture.
 *
 * Measured as draws into anything other than the screen. The shadow is the
 * only thing this scene renders off-screen, so any such draw during a turn is
 * the shadow being redrawn.
 */
test('turning the body does not redraw its shadow', async ({ page }) => {
  await page.addInitScript(() => {
    const counts = { offscreen: 0, onscreen: 0 };
    Object.assign(window, { __draws: counts });
    let offscreen = false;
    // The originals are invoked with the live WebGL context via apply below.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const bind = WebGL2RenderingContext.prototype.bindFramebuffer;
    WebGL2RenderingContext.prototype.bindFramebuffer = function (...args) {
      offscreen = args[1] !== null;
      return bind.apply(this, args);
    };
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const drawElements = WebGL2RenderingContext.prototype.drawElements;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      if (offscreen) counts.offscreen += 1;
      else counts.onscreen += 1;
      return drawElements.apply(this, args);
    };
  });
  await page.setViewportSize({ width: 393, height: 852 });
  const user = await createUser('shadow-once', { onboarded: true });
  await signIn(page, user);
  await waitForCatalogue(page);
  await openTab(page, 'Learn');

  const canvas = page.locator('[data-tour="body"] canvas');
  await expect(canvas).toBeVisible();
  const draws = () =>
    page.evaluate(
      () => (window as unknown as { __draws: { offscreen: number; onscreen: number } }).__draws,
    );

  // The shadow was drawn, once, when the body arrived. Wait for the canvas
  // to go quiet so the turn below is the only thing drawing.
  await expect.poll(async () => (await draws()).offscreen).toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const before = (await draws()).onscreen;
      await page.waitForTimeout(250);
      return before === (await draws()).onscreen;
    })
    .toBe(true);

  const before = await draws();
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.85, box.y + box.height * 0.5, { steps: 16 });
  await page.mouse.up();
  await page.waitForTimeout(500);
  const after = await draws();

  // The turn drew frames…
  expect(after.onscreen).toBeGreaterThan(before.onscreen);
  // …and none of them redrew the shadow.
  expect(after.offscreen).toBe(before.offscreen);
});
