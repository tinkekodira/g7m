/**
 * The two Sign in with Apple questions the app's first load has to answer:
 * whether to draw the button, and whether this is an Apple account. ADR-0201.
 *
 * Kept apart from `apple-sign-in.ts` because a module is never split between
 * chunks: the sign-in screen and the store are in the entry, and importing
 * these from there would bring the nonce, the hashing and the rest of the flow
 * into the entry with them, where the budget has no room for code that runs
 * only when the button is pressed.
 */
import type { PlatformInfo } from '../platform.js';

/**
 * Whether the Apple button belongs on this screen: only in the iOS app.
 *
 * The native sheet exists nowhere else. On the web and on Android, Sign in
 * with Apple would need Apple's browser flow, a Services ID and a client
 * secret that expires every six months, and neither of those places is where
 * Apple's rule about offering it applies. ADR-0201.
 */
export function showsAppleSignIn(platform: Pick<PlatformInfo, 'shell' | 'platform'>): boolean {
  return platform.shell === 'capacitor' && platform.platform === 'ios';
}

/**
 * Whether this account signs in with Apple.
 *
 * Read from `app_metadata.providers`, which Supabase keeps and the user cannot
 * write. The welcome flow uses it to leave out the name question once Apple
 * has answered it.
 */
export function signsInWithApple(
  appMetadata: { readonly provider?: unknown; readonly providers?: unknown } | undefined,
): boolean {
  if (appMetadata === undefined) return false;
  if (Array.isArray(appMetadata.providers) && appMetadata.providers.includes('apple')) return true;
  return appMetadata.provider === 'apple';
}
