import { t } from '@g7m/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sha256Hex } from './apple-sign-in.js';

/**
 * `signInWithApple`, with the phone and the server replaced.
 *
 * The native sheet and Supabase are the two things this cannot run here, and
 * the two things whose answers decide what the action does. Everything between
 * them — the nonce pairing, the quiet cancel, the name, the new-account flag —
 * is the store's own and is what these check.
 */
const mocks = vi.hoisted(() => {
  const profileWrite = vi.fn();
  const is = vi.fn(() => profileWrite() as unknown);
  const eq = vi.fn(() => ({ is }));
  const update = vi.fn(() => ({ eq }));
  return {
    authorizeWithApple: vi.fn(),
    forgetAppleSignIn: vi.fn(),
    signInWithIdToken: vi.fn(),
    updateUser: vi.fn(),
    from: vi.fn(() => ({ update })),
    update,
    eq,
    is,
    profileWrite,
  };
});

vi.mock('../lib/supabase.js', () => ({
  supabase: {
    auth: {
      signInWithIdToken: mocks.signInWithIdToken,
      updateUser: mocks.updateUser,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
    from: mocks.from,
  },
}));
vi.mock('../lib/native/apple-sign-in.js', () => ({
  authorizeWithApple: mocks.authorizeWithApple,
  forgetAppleSignIn: mocks.forgetAppleSignIn,
}));
vi.mock('../lib/native/shell.js', () => ({
  APP_SCHEME: 'g7m',
  AUTH_CALLBACK_URL: 'g7m://auth-callback',
  closeExternal: vi.fn(),
  isNative: () => true,
  listenForAppUrl: vi.fn(() => () => undefined),
  openExternal: vi.fn(),
}));
// The real ones open the offline database, which needs a browser.
vi.mock('../lib/powersync/database.js', () => ({
  forgetDeletedAccount: vi.fn(),
  handOverDevice: vi.fn(),
}));
vi.mock('../lib/friends/cache.js', () => ({ forgetFriendsOnDevice: vi.fn() }));

const { useAuthStore } = await import('./auth-store.js');

const NOW = '2026-12-02T10:00:00.000Z';
function user(createdAt: string) {
  return { id: 'u1', created_at: createdAt, last_sign_in_at: NOW };
}

beforeEach(() => {
  vi.clearAllMocks();
  useAuthStore.setState({ busy: false, error: null, notice: null, registeredUserId: null });
  mocks.profileWrite.mockResolvedValue({ error: null });
  mocks.updateUser.mockResolvedValue({ data: {}, error: null });
});

describe('signing in with Apple', () => {
  it('sends Apple the hash of the nonce and Supabase the nonce itself', async () => {
    mocks.authorizeWithApple.mockResolvedValue({
      idToken: 'apple-token',
      givenName: null,
      familyName: null,
    });
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: user(NOW) }, error: null });

    await useAuthStore.getState().signInWithApple();

    const [hashed] = mocks.authorizeWithApple.mock.calls[0] as [string];
    const [request] = mocks.signInWithIdToken.mock.calls[0] as [
      { provider: string; token: string; nonce: string },
    ];
    expect(request.provider).toBe('apple');
    expect(request.token).toBe('apple-token');
    expect(request.nonce).toMatch(/^[0-9a-f]{64}$/);
    expect(hashed).toBe(await sha256Hex(request.nonce));
    expect(useAuthStore.getState()).toMatchObject({ busy: false, error: null });
  });

  it('keeps the name Apple gives on the first sign-in, without overwriting one', async () => {
    mocks.authorizeWithApple.mockResolvedValue({
      idToken: 'apple-token',
      givenName: 'Ana',
      familyName: 'Horvat',
    });
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: user(NOW) }, error: null });

    await useAuthStore.getState().signInWithApple();

    expect(mocks.from).toHaveBeenCalledWith('profiles');
    expect(mocks.update).toHaveBeenCalledWith({ display_name: 'Ana Horvat' });
    expect(mocks.eq).toHaveBeenCalledWith('user_id', 'u1');
    expect(mocks.is).toHaveBeenCalledWith('display_name', null);
    expect(mocks.updateUser).toHaveBeenCalledWith({ data: { full_name: 'Ana Horvat' } });
  });

  it('opens the welcome questions at once for a new account', async () => {
    mocks.authorizeWithApple.mockResolvedValue({
      idToken: 'apple-token',
      givenName: 'Ana',
      familyName: null,
    });
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: user(NOW) }, error: null });

    await useAuthStore.getState().signInWithApple();

    expect(useAuthStore.getState().registeredUserId).toBe('u1');
  });

  it('writes nothing and opens nothing new for a returning account', async () => {
    mocks.authorizeWithApple.mockResolvedValue({
      idToken: 'apple-token',
      givenName: null,
      familyName: null,
    });
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: user('2026-10-01T09:00:00.000Z') },
      error: null,
    });

    await useAuthStore.getState().signInWithApple();

    expect(useAuthStore.getState().registeredUserId).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.updateUser).not.toHaveBeenCalled();
  });

  it('says nothing when the person closes the sheet', async () => {
    mocks.authorizeWithApple.mockRejectedValue(
      new Error(
        'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)',
      ),
    );

    await useAuthStore.getState().signInWithApple();

    expect(useAuthStore.getState()).toMatchObject({ busy: false, error: null, notice: null });
    expect(mocks.signInWithIdToken).not.toHaveBeenCalled();
  });

  it('says so when Apple fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.authorizeWithApple.mockRejectedValue(
      new Error(
        'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1000.)',
      ),
    );

    await useAuthStore.getState().signInWithApple();

    expect(useAuthStore.getState()).toMatchObject({
      busy: false,
      error: t().auth.notices.appleFailed,
    });
    expect(mocks.signInWithIdToken).not.toHaveBeenCalled();
  });

  it('says what Supabase refused, in the words every sign-in uses', async () => {
    mocks.authorizeWithApple.mockResolvedValue({
      idToken: 'apple-token',
      givenName: null,
      familyName: null,
    });
    mocks.signInWithIdToken.mockResolvedValue({
      data: { user: null, session: null },
      error: { message: 'Failed to fetch' },
    });

    await useAuthStore.getState().signInWithApple();

    expect(useAuthStore.getState()).toMatchObject({
      busy: false,
      error: t().auth.errors.network,
      registeredUserId: null,
    });
  });

  it('still signs in when the name cannot be saved', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.authorizeWithApple.mockResolvedValue({
      idToken: 'apple-token',
      givenName: 'Ana',
      familyName: null,
    });
    mocks.signInWithIdToken.mockResolvedValue({ data: { user: user(NOW) }, error: null });
    mocks.profileWrite.mockResolvedValue({ error: { message: 'Failed to fetch' } });

    await useAuthStore.getState().signInWithApple();

    expect(useAuthStore.getState()).toMatchObject({ busy: false, error: null });
  });
});
