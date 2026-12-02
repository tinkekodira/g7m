/**
 * Sign in with Apple, from the press of the button to a session (ADR-0201).
 *
 * Loaded by `signInWithApple` in the store when the button is pressed, not
 * with the app: the button exists only on iOS, most sign-ins never press it,
 * and the app's first load has a budget it is close to.
 */
import { t } from '@g7m/i18n';
import { supabase } from '../lib/supabase.js';
import { authorizeWithApple, type AppleCredential } from '../lib/native/apple-sign-in.js';
import {
  appleDisplayName,
  errorMessage,
  isAppleCancel,
  isFirstSignIn,
  randomNonce,
  sha256Hex,
} from './apple-sign-in.js';
import { friendlyAuthError } from './auth-state.js';

/**
 * Run the sheet and sign in. Resolves to the message to show, or null — on
 * success, and also when the person closed the sheet, which is a decision
 * and not a failure.
 *
 * The raw nonce goes to Supabase and its hash to Apple, which writes the hash
 * into the identity token. Supabase hashes the raw one again and compares, so
 * a token can only be spent by the sign-in that asked for it.
 *
 * Two things only Apple's first answer carries are dealt with here, because
 * nothing later can recover them:
 *
 * - **Whether the account is new.** `onNewAccount` hears about it before
 *   anything else is written, so a new account opens the welcome questions at
 *   once, as a new email account does, instead of waiting for its profile to
 *   sync.
 * - **The name.** Apple sends it once, ever, for this app and this Apple ID.
 *   The identity token has no name in it, so the signup trigger that copies
 *   Google's name into the profile finds nothing.
 */
export async function signInWithAppleSheet(
  onNewAccount: (userId: string) => void,
): Promise<string | null> {
  const rawNonce = randomNonce();
  let credential: AppleCredential;
  try {
    credential = await authorizeWithApple(await sha256Hex(rawNonce));
  } catch (cause: unknown) {
    if (isAppleCancel(cause)) return null;
    console.warn('Sign in with Apple failed.', errorMessage(cause));
    return t().auth.notices.appleFailed;
  }

  const { data, error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.idToken,
    nonce: rawNonce,
  });
  if (error !== null) return friendlyAuthError(error.message);

  // The listener has the session by now. The rest is what only this sign-in
  // knows.
  const user = data.user;
  if (isFirstSignIn(user)) onNewAccount(user.id);

  const name = appleDisplayName(credential.givenName, credential.familyName);
  if (name !== null) await keepAppleName(user.id, name);
  return null;
}

/**
 * Write the name Apple gave in the two places it is needed, in parallel.
 *
 * - `profiles.display_name`, only where that is still empty, so an old Apple
 *   name never overwrites one changed in the app.
 * - `user_metadata.full_name`, where Google's name already lives, and what
 *   tells the welcome flow that Apple, not the person, answered the name
 *   question (`nameFromApple`).
 *
 * Neither is worth failing the sign-in over. Without the profile write the
 * welcome flow asks for the name with Apple's already in the box; without the
 * account write it asks with the profile's.
 */
async function keepAppleName(userId: string, name: string): Promise<void> {
  const [profile, account] = await Promise.all([
    supabase
      .from('profiles')
      .update({ display_name: name })
      .eq('user_id', userId)
      .is('display_name', null),
    supabase.auth.updateUser({ data: { full_name: name } }),
  ]);
  if (profile.error !== null) console.warn('Could not save Apple’s name.', profile.error);
  if (account.error !== null) console.warn('Could not keep Apple’s name.', account.error);
}
