/**
 * Apple's own Sign in with Apple sheet, through the native plugin. ADR-0201.
 *
 * Apart from `shell.ts` because nobody needs it until the Apple button is
 * pressed: this file is only ever imported from `auth/apple-flow.ts`, which is
 * itself loaded on that press, so none of it costs the app's first load.
 * Otherwise it follows the shell's rules — iOS only, and the plugin imported
 * when it is used.
 */
import { nativePlatform } from './shell.js';

/** What Apple's sheet hands back: the token for Supabase, and a name at most once. */
export interface AppleCredential {
  readonly idToken: string;
  readonly givenName: string | null;
  readonly familyName: string | null;
}

/**
 * Show the sheet. `hashedNonce` goes into the request and comes back inside
 * the identity token; the raw nonce stays with the caller, for Supabase.
 *
 * Unlike the calls in `shell.ts`, this one rejects rather than shrugging: the
 * caller has to tell somebody closing the sheet (say nothing) from Apple
 * refusing (say so), and only the error can tell them apart. `isAppleCancel`
 * reads it.
 *
 * No `scopes`: the plugin casts the strings it is given straight to
 * `ASAuthorization.Scope`, whose raw value for the name is `full_name`, not the
 * `name` its documentation suggests. Its own default is already name and
 * email, which is what is wanted.
 */
export async function authorizeWithApple(hashedNonce: string): Promise<AppleCredential> {
  if (nativePlatform() !== 'ios') throw new Error('Sign in with Apple is only offered on iOS.');
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  // No client ID, and an empty redirect: the native sheet needs neither, and
  // an empty `redirectUrl` is the plugin's documented way of saying "do not
  // post the result to a server of ours", which there is not.
  await SocialLogin.initialize({ apple: { redirectUrl: '' } });
  const { result } = await SocialLogin.login({
    provider: 'apple',
    options: { nonce: hashedNonce },
  });
  if (result.idToken === null || result.idToken === '') {
    throw new Error('Apple returned no identity token.');
  }
  return {
    idToken: result.idToken,
    givenName: result.profile.givenName,
    familyName: result.profile.familyName,
  };
}

/**
 * Forget what the plugin keeps on this phone: the last identity token, and
 * the name it saved from the first sign-in so it could hand it back on later
 * ones. Called when the account is deleted, so nothing of it is left here.
 * Never fails: the account is already gone by then.
 */
export async function forgetAppleSignIn(): Promise<void> {
  if (nativePlatform() !== 'ios') return;
  try {
    const { SocialLogin } = await import('@capgo/capacitor-social-login');
    await SocialLogin.logout({ provider: 'apple', clearCachedUserInfo: true });
  } catch (error: unknown) {
    console.warn('Native apple sign-in is unavailable', error);
  }
}
