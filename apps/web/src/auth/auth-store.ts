import { t } from '@g7m/i18n';
import { create } from 'zustand';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase.js';
import { appBaseUrl } from '../lib/app-url.js';
import {
  APP_SCHEME,
  AUTH_CALLBACK_URL,
  closeExternal,
  isNative,
  listenForAppUrl,
  openExternal,
} from '../lib/native/shell.js';
import { signsInWithApple } from './apple-account.js';
import { authCodeFrom } from '../lib/native/shell-rules.js';
import { forgetDeletedAccount, handOverDevice } from '../lib/powersync/database.js';
import { forgetFriendsOnDevice } from '../lib/friends/cache.js';
import { accountDeletedNotice, describeDeletionError } from '../lib/account-words.js';
import {
  INITIAL_AUTH_STATE,
  friendlyAuthError,
  nextAuthState,
  type AuthStatus,
} from './auth-state.js';

/**
 * Session state, and the things a user can do about it.
 *
 * Zustand holds UI state only (Brief §3). The session is the one piece of
 * server state that genuinely belongs here rather than in the database layer,
 * because every route guard and every query needs it synchronously.
 */

interface AuthStore {
  readonly status: AuthStatus;
  readonly session: Session | null;
  /** Non-null only after a failed attempt. Cleared when the user tries again. */
  readonly error: string | null;
  /**
   * Something that went right and needs saying.
   *
   * Sign-up with email confirmation on, and a reset email being sent, both
   * succeed while leaving the screen looking exactly as it did — which reads
   * as nothing having happened, and gets the button pressed again.
   */
  readonly notice: string | null;
  /** True while a request is in flight. */
  readonly busy: boolean;
  /** Lets a successful registration open question one before the profile syncs. */
  readonly registeredUserId: string | null;

  initialize: () => () => void;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  /** Apple's native sheet, iOS only (ADR-0201). Closing the sheet is not an error. */
  signInWithApple: () => Promise<void>;
  signOut: () => Promise<void>;
  /**
   * Delete the account on the server, then everything of it on this device.
   * Resolves to what went wrong, or null when it is gone.
   */
  deleteAccount: () => Promise<string | null>;
  /** Send a reset email. Says nothing about whether the address has an account. */
  requestPasswordReset: (email: string) => Promise<void>;
  /** Set a new password for the session a recovery link opened. */
  setPassword: (password: string) => Promise<void>;
  /** Leave recovery without changing anything. */
  dismissRecovery: () => void;
  clearError: () => void;
}

export const useAuthStore = create<AuthStore>((set, get) => ({
  ...INITIAL_AUTH_STATE,
  error: null,
  notice: null,
  busy: false,
  registeredUserId: null,

  /**
   * Subscribe to Supabase's auth state. Returns an unsubscribe function, so the
   * caller owns the lifetime — under React StrictMode the effect runs twice in
   * development, and a leaked listener means every event handled twice.
   *
   * `onAuthStateChange` fires INITIAL_SESSION immediately with the restored
   * session, so there is no separate getSession() call to race against it.
   */
  initialize: () => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      set((state) => ({
        ...nextAuthState({ status: state.status, session: state.session }, event, session),
        registeredUserId: event === 'SIGNED_OUT' ? null : state.registeredUserId,
      }));
    });

    /**
     * The other way a session can arrive: the system handing the app the URL
     * Google sent the browser back to (ADR-0074).
     *
     * In a browser this is what `detectSessionInUrl` does by itself. A native
     * app never gets that URL as a page load — it gets it as an event — so the
     * code is taken off it here and exchanged by hand. Nothing happens in a
     * browser, where the listener is never attached.
     */
    const stopListening = listenForAppUrl((url) => {
      const code = authCodeFrom(url, APP_SCHEME);
      if (code === null) return;
      void closeExternal();
      void supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
        if (error !== null) set({ busy: false, error: friendlyAuthError(error.message) });
      });
    });

    return () => {
      data.subscription.unsubscribe();
      stopListening();
    };
  },

  signIn: async (email, password) => {
    set({ busy: true, error: null, notice: null });
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    // On success the listener sets the session; setting it here too would race.
    set({ busy: false, error: error === null ? null : friendlyAuthError(error.message) });
  },

  signUp: async (email, password) => {
    set({ busy: true, error: null, notice: null, registeredUserId: null });
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error !== null) {
      set({ busy: false, error: friendlyAuthError(error.message) });
      return;
    }
    /**
     * With email confirmation switched on, a successful sign-up returns a user
     * and no session — nothing changes on screen, and the natural reading is
     * that the button did not work. Say so instead.
     */
    const needsConfirmation = data.session === null && data.user !== null;
    set({
      busy: false,
      error: null,
      registeredUserId: data.session?.user.id ?? null,
      notice: needsConfirmation ? t().auth.notices.confirm : null,
    });
  },

  signInWithGoogle: async () => {
    set({ busy: true, error: null });
    /**
     * In the app, the sign-in happens in the system browser and comes back
     * through `g7m://auth-callback`. Google refuses to serve its consent
     * screen inside an app's own WebView, and it is the right shape anyway:
     * the password is typed into the browser rather than into us.
     */
    const native = isNative();
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        ...(native ? { skipBrowserRedirect: true } : {}),
        /**
         * Where Google sends the browser back to. NOT `location.origin` —
         * that drops the `/g7m/` subpath the app is served from on Pages.
         *
         * This must also appear in the Supabase redirect allow-list
         * (supabase/config.toml, `additional_redirect_urls`). Supabase does not
         * error on an unlisted value; it silently substitutes `site_url`, which
         * once sent an iPhone to a dev server it could never reach.
         */
        redirectTo: native ? AUTH_CALLBACK_URL : appBaseUrl(),
        queryParams: {
          // Ask for a refresh token every time rather than only on first
          // consent, so re-authenticating after a revoke actually works.
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });
    if (error !== null) {
      set({ busy: false, error: friendlyAuthError(error.message) });
      return;
    }
    // In a browser the call above has already navigated away, so `busy` is
    // left standing. In the app it returns the URL to open instead, and the
    // session arrives later through `appUrlOpen`.
    if (native && data.url !== null) {
      const opened = await openExternal(data.url);
      if (!opened) set({ busy: false, error: t().auth.notices.googleFailed });
    }
  },

  /**
   * Sign in with Apple, through Apple's own sheet rather than a browser
   * (ADR-0201). The work is in `apple-flow.ts`, loaded on the press so that
   * none of it is in the app's first load. Closing the sheet comes back as no
   * message at all: the screen returns to how it was.
   */
  signInWithApple: async () => {
    set({ busy: true, error: null, notice: null, registeredUserId: null });
    let error: string | null;
    try {
      const { signInWithAppleSheet } = await import('./apple-flow.js');
      error = await signInWithAppleSheet((userId) => {
        set({ registeredUserId: userId });
      });
    } catch (cause: unknown) {
      console.warn('Sign in with Apple failed.', cause);
      error = t().auth.notices.appleFailed;
    }
    // On success the listener has already set the session.
    set({ busy: false, error });
  },

  /**
   * End the session, and hand the device over first.
   *
   * The order matters. PowerSync keeps one local database and one write queue
   * for whoever is signed in, so anything still queued here would be uploaded
   * with the *next* account's token — refused by row level security, correctly,
   * and then thrown away as permanently unsendable. Draining before the session
   * ends is what stops a set logged on one account being destroyed by somebody
   * signing in on another.
   *
   * A queue that will not drain leaves the device untouched and says so. Unsent
   * work still on a device can be recovered by signing back in with a
   * connection; unsent work that has been deleted cannot.
   */
  signOut: async () => {
    set({ busy: true, error: null, notice: null });

    // Never allowed to block the sign-out itself: somebody handing a phone over
    // needs the session gone whatever the database is doing. Failing here
    // leaves the device as it is, which is the safe direction.
    const handover = await handOverDevice().catch((cause: unknown) => {
      console.error('Could not hand the device over cleanly.', cause);
      return { state: 'kept', pending: 0 } as const;
    });

    const { error } = await supabase.auth.signOut();
    // The friend workouts kept for offline use are somebody else's training;
    // they leave with the account that opened them (ADR-0105).
    forgetFriendsOnDevice();

    const unsent =
      handover.state === 'kept' && handover.pending > 0
        ? t().auth.notices.unsent(handover.pending)
        : null;

    set({
      busy: false,
      error: error === null ? null : friendlyAuthError(error.message),
      notice: unsent,
    });
  },

  /**
   * Delete the account: the server first, then this device, then the session.
   *
   * The server first because it is the part that can fail — no connection, an
   * expired token — and until it has succeeded nothing may be touched here:
   * wiping the device of an account that still exists would only lose the
   * unsent sets on it. Once the server has said yes, the account is gone and
   * the rest cannot fail in a way that matters. The device is cleared without
   * draining (`forgetDeletedAccount` says why), and the session is ended
   * locally: a global sign-out would ask a server that no longer has the user
   * to revoke tokens that the deletion already took with it.
   *
   * The result is returned rather than put in `error`, because it is shown in
   * Settings, not on the sign-in screen that `error` belongs to. The notice
   * afterwards is the other way round — it is for the sign-in screen, where
   * the person lands.
   */
  deleteAccount: async () => {
    set({ busy: true, error: null, notice: null });
    const appleAccount = signsInWithApple(get().session?.user.app_metadata);

    const { error } = await supabase.rpc('delete_my_account');
    if (error !== null) {
      set({ busy: false });
      return describeDeletionError(error.message);
    }

    // The Apple plugin keeps the account's last token and its name on the
    // phone. Revoking the account's Apple tokens with Apple is a server's job
    // and is not done yet (ADR-0201).
    if (appleAccount) {
      await import('../lib/native/apple-sign-in.js')
        .then(({ forgetAppleSignIn }) => forgetAppleSignIn())
        .catch((cause: unknown) => {
          console.warn('Could not clear Apple sign-in from this device.', cause);
        });
    }

    await forgetDeletedAccount().catch((cause: unknown) => {
      // The server copy is gone either way. What is left on the device is
      // removed by the owner check the next time anyone signs in here.
      console.error('The account was deleted, but this device could not be cleared.', cause);
    });
    await supabase.auth.signOut({ scope: 'local' });
    forgetFriendsOnDevice();

    set({ busy: false, error: null, notice: accountDeletedNotice() });
    return null;
  },

  /**
   * Ask for a reset email.
   *
   * `redirectTo` is the app's own URL for the same reason the OAuth redirect
   * is (see above): `location.origin` drops the `/g7m/` subpath, and Supabase
   * silently substitutes `site_url` for anything not on the allow-list rather
   * than erroring.
   */
  requestPasswordReset: async (email) => {
    set({ busy: true, error: null, notice: null });
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: appBaseUrl(),
    });
    if (error !== null) {
      set({ busy: false, error: friendlyAuthError(error.message) });
      return;
    }
    /**
     * The same message whether or not that address has an account.
     *
     * Supabase does not say, on purpose — otherwise this form is a way for a
     * stranger to find out who has one. The wording has to hold that line
     * without sounding evasive.
     */
    set({
      busy: false,
      notice: t().auth.notices.resetSent,
    });
  },

  setPassword: async (password) => {
    set({ busy: true, error: null, notice: null });
    const { error } = await supabase.auth.updateUser({ password });
    if (error !== null) {
      set({ busy: false, error: friendlyAuthError(error.message) });
      return;
    }
    // USER_UPDATED follows and ends the recovery; the listener handles it.
    set({ busy: false, error: null, notice: null });
  },

  dismissRecovery: () => {
    const { session } = get();
    if (session === null) return;
    set({ status: 'signed-in', error: null, notice: null });
  },

  clearError: () => {
    if (get().error !== null || get().notice !== null) set({ error: null, notice: null });
  },
}));
