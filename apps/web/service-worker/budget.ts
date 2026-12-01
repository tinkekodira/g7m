/**
 * A ceiling on the first chunk every user downloads.
 *
 * Build-time only — imported by `plugin.ts`, never by the worker or the app.
 *
 * This exists because a 627 KB regression shipped without anyone noticing.
 * `three` was pulled into the entry by a module that only needed it on one
 * screen, the entry went from 915 KB to 1.5 MB, and the only signal was a Vite
 * warning in a wall of build output that says the same thing on every build.
 *
 * A number that fails the build is the difference between a warning and a
 * check. The limit has headroom over today's size rather than being pinned to
 * it: this is here to catch a dependency arriving in the wrong chunk, not to
 * argue about ten kilobytes.
 */

/**
 * Roughly 9% above where the entry sits today.
 *
 * Lowered from 1,100,000 by the performance pass (ADR-0078), which took the
 * entry from 980 KB to 700 KB — 295 KB to 213 KB over the wire. Every screen
 * but Home now loads on demand; the achievements catalogue is a chunk of its
 * own; and Zod, which was 76 KB to validate four environment strings that are
 * fixed at build time, was replaced by `env-check.ts`.
 *
 * What is left is mostly unavoidable, and worth naming so that whoever trips
 * this next knows what they are looking at: React and its DOM renderer
 * (186 KB), the Supabase client (208 KB), PowerSync and wa-sqlite (107 KB),
 * the router (37 KB), and this app's own `db` and `core` packages (71 KB).
 *
 * The largest remaining *waste* is about 82 KB of Supabase: `createClient`
 * builds a realtime client in its constructor and statically imports the
 * storage and functions clients, none of which this app ever calls. Dropping
 * them means wiring `GoTrueClient` and `PostgrestClient` together by hand,
 * which means owning the auth storage key and the token refresh — a bad trade
 * for 25 KB gzipped, given that getting it wrong signs everybody out.
 */
// ADR-0161: the tour's small route hooks add to the entry; its UI stays lazy.
// ADR-0169: per-mutation workout correction guards live in the shared repositories.
// Allow 2 KB for those checks; detail/editor UI still loads with its route.
// ADR-0177: allow 1 KB for the shared history repository's exercise-usage query.
// Ordering and picker UI remain in the lazy exercise-library route.
// ADR-0178: allow 9 KB for the shared gyms repository, the session's gym, the
// per-gym comparison SQL and core lift keys, and the pin icon. The settings
// panel, start-dialog chips, switcher sheet and gym filters are lazy chunks.
// ADR-0201: allow 2 KB for the iOS Sign in with Apple button (Apple's logo is
// drawn inline, so the sign-in screen never waits for it), the store's hand-off
// and the platform check. The nonce, the native sheet and the name writes load
// when the button is pressed; the plugin is a chunk of its own.
export const ENTRY_BUDGET_BYTES = 796_000;

/**
 * The module entry from a built `index.html`.
 *
 * Null when there is no module script, which is not this file's problem to
 * report — a build with no entry has gone wrong somewhere louder.
 */
export function entryScript(html: string): string | null {
  // Vite emits `<script type="module" crossorigin src="./assets/index-HASH.js">`.
  // Attribute order is not guaranteed, so the src is found on its own and the
  // module-ness checked separately.
  for (const tag of html.match(/<script\b[^>]*>/g) ?? []) {
    if (!tag.includes('type="module"')) continue;
    const src = /src="([^"]+)"/.exec(tag)?.[1];
    if (src !== undefined) return src.replace(/^\.?\//, '');
  }
  return null;
}

/**
 * What to say when the entry is too big, or null when it is not.
 *
 * Returns the message rather than throwing so the caller decides how loud to
 * be, and so this can be tested without catching anything.
 */
export function describeOverBudget(
  file: string,
  bytes: number,
  limit = ENTRY_BUDGET_BYTES,
): string | null {
  if (bytes <= limit) return null;

  const kb = (value: number): string => `${String(Math.round(value / 1024))} KB`;
  return (
    `The entry chunk ${file} is ${kb(bytes)}, over the ${kb(limit)} budget.\n` +
    'Something large is being imported by a module the entry can reach. A ' +
    'dependency only one screen needs — three.js, a chart library, a PDF ' +
    'writer — belongs behind a dynamic import, not a static one.\n' +
    'If the growth is genuine, raise ENTRY_BUDGET_BYTES deliberately and say ' +
    'why in the commit.'
  );
}
