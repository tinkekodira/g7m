import { describe, expect, it } from 'vitest';
import {
  appleDisplayName,
  isAppleCancel,
  isFirstSignIn,
  nameFromApple,
  randomNonce,
  sha256Hex,
} from './apple-sign-in.js';
import { showsAppleSignIn, signsInWithApple } from './apple-account.js';

describe('the nonce', () => {
  it('is 32 random bytes written as 64 hex characters', () => {
    const nonce = randomNonce();
    expect(nonce).toMatch(/^[0-9a-f]{64}$/);
  });

  it('is different every time', () => {
    const nonces = new Set(Array.from({ length: 50 }, () => randomNonce()));
    expect(nonces.size).toBe(50);
  });

  it('is hashed with SHA-256 into the lower-case hex Apple and Supabase compare', async () => {
    // The FIPS 180-2 test vectors, so this checks the algorithm, not itself.
    expect(await sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(await sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
  });

  it('never sends Apple the nonce itself', async () => {
    const nonce = randomNonce();
    const hashed = await sha256Hex(nonce);
    expect(hashed).not.toBe(nonce);
    expect(hashed).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('closing the Apple sheet', () => {
  it('is recognised in English and in a translated message alike', () => {
    expect(
      isAppleCancel(
        new Error(
          'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1001.)',
        ),
      ),
    ).toBe(true);
    expect(
      isAppleCancel(
        'Der Vorgang konnte nicht abgeschlossen werden. (com.apple.AuthenticationServices.AuthorizationError-Fehler 1001.)',
      ),
    ).toBe(true);
  });

  it('is recognised from the plugin’s own cancel code', () => {
    expect(isAppleCancel({ code: 'USER_CANCELLED', message: 'popup closed' })).toBe(true);
  });

  it('is not confused with Apple failing', () => {
    // 1000 is `unknown`: what an app without the entitlement gets.
    expect(
      isAppleCancel(
        new Error(
          'The operation couldn’t be completed. (com.apple.AuthenticationServices.AuthorizationError error 1000.)',
        ),
      ),
    ).toBe(false);
    expect(isAppleCancel(new Error('Request failed with status 1001'))).toBe(false);
    expect(isAppleCancel(new Error('Apple returned no identity token.'))).toBe(false);
    expect(isAppleCancel(undefined)).toBe(false);
  });
});

describe('the name Apple gives', () => {
  it('joins the parts it sent', () => {
    expect(appleDisplayName('Ana', 'Horvat')).toBe('Ana Horvat');
    expect(appleDisplayName('Ana', null)).toBe('Ana');
    expect(appleDisplayName(null, 'Horvat')).toBe('Horvat');
  });

  it('is nothing on every sign-in after the first, however the plugin says so', () => {
    expect(appleDisplayName(null, null)).toBeNull();
    expect(appleDisplayName(undefined, undefined)).toBeNull();
    expect(appleDisplayName('', '')).toBeNull();
    expect(appleDisplayName('  ', '')).toBeNull();
  });

  it('is trimmed', () => {
    expect(appleDisplayName(' Ana ', ' Horvat ')).toBe('Ana Horvat');
  });
});

describe('where the Apple button appears', () => {
  it('appears in the iOS app', () => {
    expect(showsAppleSignIn({ shell: 'capacitor', platform: 'ios' })).toBe(true);
  });

  it('does not appear on Android, on the web or on the desktop', () => {
    expect(showsAppleSignIn({ shell: 'capacitor', platform: 'android' })).toBe(false);
    expect(showsAppleSignIn({ shell: 'browser', platform: 'web' })).toBe(false);
    expect(showsAppleSignIn({ shell: 'tauri', platform: 'macos' })).toBe(false);
  });
});

describe('a new account', () => {
  it('is one whose sign-in came moments after it was made', () => {
    expect(
      isFirstSignIn({
        created_at: '2026-12-02T10:00:00.000Z',
        last_sign_in_at: '2026-12-02T10:00:00.412Z',
      }),
    ).toBe(true);
  });

  it('is not one made earlier', () => {
    expect(
      isFirstSignIn({
        created_at: '2026-11-02T10:00:00.000Z',
        last_sign_in_at: '2026-12-02T10:00:00.000Z',
      }),
    ).toBe(false);
  });

  it('is not assumed when the server leaves something out', () => {
    expect(isFirstSignIn({ created_at: '2026-12-02T10:00:00.000Z' })).toBe(false);
    expect(isFirstSignIn({ created_at: 'nonsense', last_sign_in_at: 'nonsense' })).toBe(false);
  });
});

describe('an Apple account', () => {
  it('is known from the providers Supabase records', () => {
    expect(signsInWithApple({ provider: 'apple', providers: ['apple'] })).toBe(true);
    expect(signsInWithApple({ provider: 'email', providers: ['email', 'apple'] })).toBe(true);
    expect(signsInWithApple({ provider: 'google', providers: ['google'] })).toBe(false);
    expect(signsInWithApple(undefined)).toBe(false);
  });

  it('has a name from Apple only when Apple gave one', () => {
    const apple = { provider: 'apple', providers: ['apple'] };
    expect(nameFromApple({ app_metadata: apple, user_metadata: { full_name: 'Ana Horvat' } })).toBe(
      'Ana Horvat',
    );
    expect(nameFromApple({ app_metadata: apple, user_metadata: {} })).toBeNull();
    expect(nameFromApple({ app_metadata: apple, user_metadata: { full_name: ' ' } })).toBeNull();
    expect(nameFromApple(null)).toBeNull();
  });

  it('is the only kind whose name counts as Apple’s', () => {
    // Google's name is in the same field; it does not skip Apple's question.
    expect(
      nameFromApple({
        app_metadata: { provider: 'google', providers: ['google'] },
        user_metadata: { full_name: 'Ana Horvat' },
      }),
    ).toBeNull();
  });
});
