import { t } from '@g7m/i18n';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlatformInfo } from '../platform.js';

/**
 * Where the Apple button is drawn, from the screen itself rather than from the
 * rule alone: a button the rule allows but the screen forgets, or draws below
 * Google, is what Apple's review would see.
 */
const platform = vi.hoisted(() => {
  const state: { current: Pick<PlatformInfo, 'shell' | 'platform'> } = {
    current: { shell: 'browser', platform: 'web' },
  };
  return state;
});

vi.mock('../platform.js', () => ({
  detectPlatform: () => ({
    ...platform.current,
    hasFinePointer: false,
    prefersReducedMotion: false,
  }),
}));

// The screen reads the store through selectors; this hands them a signed-out,
// idle state without the store's own imports (Supabase, the offline database).
vi.mock('./auth-store.js', () => {
  const state = {
    busy: false,
    error: null,
    notice: null,
    signIn: vi.fn(),
    signUp: vi.fn(),
    signInWithGoogle: vi.fn(),
    signInWithApple: vi.fn(),
    requestPasswordReset: vi.fn(),
    clearError: vi.fn(),
  };
  return { useAuthStore: (select: (s: typeof state) => unknown) => select(state) };
});

const { SignInScreen } = await import('./SignInScreen.js');

function render(): string {
  return renderToStaticMarkup(createElement(SignInScreen));
}

beforeEach(() => {
  platform.current = { shell: 'browser', platform: 'web' };
});

describe('the Apple button', () => {
  it('is on the sign-in screen in the iOS app, above Google', () => {
    platform.current = { shell: 'capacitor', platform: 'ios' };
    const html = render();
    expect(html).toContain(t().auth.apple);
    expect(html).toContain('apple-sign-in');
    expect(html.indexOf(t().auth.apple)).toBeLessThan(html.indexOf(t().auth.google));
  });

  it('is not in the Android app', () => {
    platform.current = { shell: 'capacitor', platform: 'android' };
    const html = render();
    expect(html).not.toContain(t().auth.apple);
    expect(html).toContain(t().auth.google);
  });

  it('is not on the web', () => {
    const html = render();
    expect(html).not.toContain(t().auth.apple);
    expect(html).toContain(t().auth.google);
  });
});
