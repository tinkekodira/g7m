/**
 * The parts of Sign in with Apple that can be decided without a phone.
 * ADR-0201.
 *
 * The sheet itself is native (`lib/native/apple-sign-in.ts`), the flow that
 * runs it is `apple-flow.ts`, and the session comes from Supabase. What is left — the nonce, what counts
 * as a cancel, which name Apple gave us, and where the button may appear — is
 * here, where it can be tested.
 */
import { signsInWithApple } from './apple-account.js';

/**
 * A fresh random nonce, as 64 hex characters (32 bytes).
 *
 * The nonce is what ties an identity token to this one sign-in. Apple receives
 * its SHA-256 hash and copies it into the token; Supabase receives the raw
 * value, hashes it again and refuses a token whose hash differs. A token
 * lifted from somewhere else therefore cannot be replayed here. It has to be
 * unpredictable, so it comes from the platform's cryptographic generator,
 * never from `Math.random`.
 */
export function randomNonce(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

/**
 * The SHA-256 of `text`, as lower-case hex: the form Apple puts in the token's
 * `nonce` claim and the form Supabase compares it against.
 *
 * `crypto.subtle` exists only in a secure context. The iOS app's
 * `capacitor://localhost` is one, which the offline database already depends
 * on: OPFS has the same requirement (ADR-0026).
 */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Whether a failed authorisation was the person closing the sheet.
 *
 * That is a choice, not an error, and it gets no message. The plugin rejects
 * with the native error's localised description and no code, so the message
 * is all there is to go on. The prose is translated into the phone's language,
 * but the error domain and code are not: `ASAuthorizationError.canceled` is
 * 1001 in every language ("…AuthorizationError error 1001.", "…
 * AuthorizationError-Fehler 1001."). `USER_CANCELLED` is the code the plugin's
 * own web code uses for the same thing, kept so an update that starts sending
 * it still reads as a cancel.
 */
export function isAppleCancel(error: unknown): boolean {
  if (typeof error === 'object' && error !== null && 'code' in error) {
    if (error.code === 'USER_CANCELLED' || error.code === '1001') return true;
  }
  const message = errorMessage(error);
  return /AuthorizationError/i.test(message) && /\b1001\b/.test(message);
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '';
}

/**
 * The name Apple supplied, as one display name, or null when it gave none.
 *
 * Apple sends the name only on the very first authorisation of this app by
 * this Apple ID, and only if the person leaves it in. Every later sign-in
 * comes without it, and the plugin may hand back empty strings rather than
 * nothing, so blank parts are dropped.
 */
export function appleDisplayName(
  givenName: string | null | undefined,
  familyName: string | null | undefined,
): string | null {
  const parts = [givenName, familyName]
    .map((part) => part?.trim() ?? '')
    .filter((part) => part !== '');
  return parts.length === 0 ? null : parts.join(' ');
}

/**
 * Whether this sign-in created the account.
 *
 * Supabase does not say so directly. It stamps `created_at` when the account
 * is made and `last_sign_in_at` on every sign-in, both by the server's clock,
 * so on the sign-in that made the account they are moments apart, and on any
 * later one they are not. The phone's own clock never enters into it.
 *
 * A wrong "yes" is cheap, because the welcome gate still prefers the profile
 * once it has synced. A wrong "no" only means waiting for that sync, which is
 * what a new Google account does.
 */
export function isFirstSignIn(user: {
  readonly created_at: string;
  readonly last_sign_in_at?: string | undefined;
}): boolean {
  if (user.last_sign_in_at === undefined) return false;
  const created = Date.parse(user.created_at);
  const signedIn = Date.parse(user.last_sign_in_at);
  if (!Number.isFinite(created) || !Number.isFinite(signedIn)) return false;
  return Math.abs(signedIn - created) < FIRST_SIGN_IN_WINDOW_MS;
}

const FIRST_SIGN_IN_WINDOW_MS = 60_000;

/**
 * The name Apple gave this account, or null.
 *
 * Kept in the account's `user_metadata.full_name` (where Google's name already
 * is) by `signInWithApple`, so it travels with the session and outlives a
 * restart halfway through the welcome questions. It is what tells "Apple
 * answered this" apart from "the person typed it", which the profile alone
 * cannot: an Apple user who shared no name and typed one must still be able to
 * step back to the question they answered.
 */
export function nameFromApple(
  user:
    | {
        readonly app_metadata?: { readonly provider?: unknown; readonly providers?: unknown };
        readonly user_metadata?: Readonly<Record<string, unknown>>;
      }
    | null
    | undefined,
): string | null {
  if (user === null || user === undefined || !signsInWithApple(user.app_metadata)) return null;
  const name = user.user_metadata?.['full_name'];
  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
}
