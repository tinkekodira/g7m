import { expect, test } from '@playwright/test';
import { createUser, sql } from './support/backend.js';
import { openTab, signIn } from './support/app.js';

// Holding a reply back needs the request to reach `page.route`, not the worker.
test.use({ serviceWorkers: 'block' });

/**
 * Going back to Friends shows your friends at once. ADR-0200.
 *
 * Every visit used to start from nothing: a skeleton, then the same round trip
 * as the first time. Now the screen opens on what it was last shown and asks
 * the server again behind it.
 *
 * The second answer is held back on purpose. Without that, the fake backend
 * answers in milliseconds and the old behaviour would pass too.
 */
test('going back to Friends shows the list before the server has answered again', async ({
  page,
}) => {
  const avery = await createUser('revisit-avery', { onboarded: true, displayName: 'Avery' });
  const quinn = await createUser('revisit-quinn', { onboarded: true, displayName: 'Quinn' });
  await sql(
    `insert into public.friendships (requester_id, addressee_id, status, responded_at)
     values ($1, $2, 'accepted', now())`,
    [avery.id, quinn.id],
  );

  await signIn(page, avery);
  await openTab(page, 'Friends');
  const friend = page.getByRole('main').getByText('Quinn', { exact: true });
  await expect(friend).toBeVisible();

  await openTab(page, 'Home');

  // From here the server is slow to answer: the list must not wait for it.
  let held = 0;
  let release = (): void => undefined;
  const answered = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/rpc/friends_overview', async (route) => {
    held += 1;
    await answered;
    await route.continue();
  });

  await openTab(page, 'Friends');
  await expect(friend).toBeVisible({ timeout: 2_000 });
  // And it did ask again, rather than only showing the old answer.
  await expect.poll(() => held).toBeGreaterThan(0);

  // Once released, the held reply and any later one go straight through.
  release();
  await expect(friend).toBeVisible();
});
