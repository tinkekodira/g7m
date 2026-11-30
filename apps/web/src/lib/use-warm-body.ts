/**
 * Load the 3D body in the background once the app is up. ADR-0199.
 *
 * Learn, Profile and the workout recap all draw the body, and the first of
 * them to open used to wait for three.js, the model file and its parse, in
 * that order. This starts that work at an idle moment after the tab screens
 * have been warmed (`preloadWhenIdle`, 2 s), so the two do not queue behind
 * each other and neither queues in front of anything somebody is waiting on.
 *
 * The profile is read once, here, rather than through `useProfileBody`: that
 * hook re-reads on every sync and every saved set, and in `AppRoutes` each
 * re-read would re-render every screen under it. One read is enough to know
 * which body to fetch; a lifter who changes it later gets it loaded by the
 * screen, as before.
 */
import { useEffect } from 'react';
import { useAuthStore } from '../auth/auth-store.js';
import { getRepositories } from './db/repositories.js';
import { whenIdle } from './lazy-screen.js';

/** After the tab screens' own warm-up, so the two are not parsed together. */
export const WARM_BODY_DELAY_MS = 4_000;

export function useWarmBody(): void {
  const userId = useAuthStore((s) => s.session?.user.id ?? '');

  useEffect(() => {
    if (userId === '') return;
    let cancelled = false;
    let cancelIdle = (): void => undefined;

    const warm = (): void => {
      // Imported here, not at the top: `anatomy-model` is a chunk of its own,
      // and a static import from this hook would put it in the entry, which
      // everybody parses before the first paint (ADR-0078).
      Promise.all([
        import('./anatomy-model.js'),
        getRepositories(userId).then((repositories) => repositories.profile.current()),
      ]).then(
        ([{ bodyFor, preloadBody }, profile]) => {
          if (!cancelled) preloadBody(profile === null ? null : bodyFor(profile.sex));
        },
        // A warm-up that fails is not worth reporting: the screen reads the
        // profile again when it opens, and that failure is shown there.
        () => undefined,
      );
    };

    // The delay first and then the idle moment, not either one: where
    // `requestIdleCallback` exists it can fire straight away, which would put
    // the parse on top of the tab screens' after all.
    const timer = setTimeout(() => {
      cancelIdle = whenIdle(warm, 1_000);
    }, WARM_BODY_DELAY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      cancelIdle();
    };
  }, [userId]);
}
