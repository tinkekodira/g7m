import { currentLocale, t } from '@g7m/i18n';
import { useState, type FormEvent } from 'react';
import { Button, TextField, cx } from '@g7m/ui';
import { useAuthStore } from './auth-store.js';
import { showsAppleSignIn } from './apple-account.js';
import { LanguageSelect } from '../components/LanguagePicker.js';
import { LegalLinks } from '../components/LegalLinks.js';
import { switchLanguage } from '../lib/language.js';
import { detectPlatform } from '../platform.js';

type Mode = 'sign-in' | 'sign-up' | 'reset';

/**
 * Email and password, or Google — and, in the iOS app, Apple (ADR-0201).
 *
 * The same form serves every mode rather than three routes: the fields are
 * nearly identical, and switching keeps whatever was already typed, which is
 * the difference between a small annoyance and retyping your email.
 *
 * **The mode switch is at the top, and it used to be at the bottom.** Below
 * the password field, below the error, below a divider, below the Google
 * button — off the bottom of a phone screen. Somebody with no account saw a
 * form headed "Sign in", filled it in, and was told their email and password
 * did not match, which is true and useless. That happened to the only person
 * using this app, and it cost them a day.
 */
export function SignInScreen() {
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const busy = useAuthStore((s) => s.busy);
  const error = useAuthStore((s) => s.error);
  const notice = useAuthStore((s) => s.notice);
  const signIn = useAuthStore((s) => s.signIn);
  const signUp = useAuthStore((s) => s.signUp);
  const signInWithGoogle = useAuthStore((s) => s.signInWithGoogle);
  const signInWithApple = useAuthStore((s) => s.signInWithApple);
  // The shell cannot change while the app runs, so this is read once.
  const [offersApple] = useState(() => showsAppleSignIn(detectPlatform()));
  const requestPasswordReset = useAuthStore((s) => s.requestPasswordReset);
  const clearError = useAuthStore((s) => s.clearError);

  const needsPassword = mode !== 'reset';
  const canSubmit = email.trim().length > 0 && (!needsPassword || password.length > 0) && !busy;

  function switchTo(next: Mode): void {
    setMode(next);
    clearError();
    // Have question one ready while the user enters their registration details.
    if (next === 'sign-up') void import('../screens/WelcomeScreen.js').catch(() => undefined);
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!canSubmit) return;

    if (mode === 'reset') {
      void requestPasswordReset(email.trim());
      return;
    }
    if (mode === 'sign-in') void signIn(email.trim(), password);
    else void signUp(email.trim(), password);
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-sm flex-col justify-center gap-6 px-4 pt-safe-top pb-safe-bottom">
      <header>
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-primary">g7m</h1>
          {/* Before an account exists there is no profile to hold a language,
              and somebody who reads no English still has to get past this
              form. The phone's own language is already applied. ADR-0181. */}
          <LanguageSelect
            compact
            label={t().auth.language}
            value={currentLocale()}
            disabled={busy}
            onChange={(locale) => {
              void switchLanguage(locale);
            }}
          />
        </div>
        <p className="mt-1 text-sm text-secondary">{t().auth.tagline}</p>
      </header>

      {mode === 'reset' ? (
        <p className="text-sm text-secondary">{t().auth.resetIntro}</p>
      ) : (
        /* Two tabs, above the fields, so both options are visible without
           scrolling and neither is hidden behind the other. */
        <div
          role="tablist"
          aria-label={t().auth.modes}
          className="flex rounded-control bg-elevated p-1"
        >
          <ModeTab
            selected={mode === 'sign-in'}
            onSelect={() => {
              switchTo('sign-in');
            }}
          >
            {t().auth.signIn}
          </ModeTab>
          <ModeTab
            selected={mode === 'sign-up'}
            onSelect={() => {
              switchTo('sign-up');
            }}
          >
            {t().auth.createAccount}
          </ModeTab>
        </div>
      )}

      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <TextField
          label={t().auth.email}
          type="email"
          inputMode="email"
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearError();
          }}
          disabled={busy}
        />

        {needsPassword && (
          <TextField
            label={t().auth.password}
            type="password"
            autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearError();
            }}
            disabled={busy}
            {...(mode === 'sign-up' ? { hint: t().auth.passwordHint } : {})}
          />
        )}

        {error !== null && (
          <div
            role="alert"
            className="rounded-control bg-accent-subtle px-3 py-2 text-sm text-primary"
          >
            <p>{error}</p>
            {/* The action the message just named, next to the message. Being
                told to create an account and then having to find where is the
                same defect one step further along. */}
            {mode === 'sign-in' && (
              <div className="mt-2 flex flex-wrap gap-4">
                <button
                  type="button"
                  className="text-accent underline underline-offset-2"
                  onClick={() => {
                    switchTo('sign-up');
                  }}
                >
                  {t().auth.createAnAccount}
                </button>
                <button
                  type="button"
                  className="text-accent underline underline-offset-2"
                  onClick={() => {
                    switchTo('reset');
                  }}
                >
                  {t().auth.resetMyPassword}
                </button>
              </div>
            )}
          </div>
        )}

        {notice !== null && (
          <p role="status" className="rounded-control bg-surface px-3 py-2 text-sm text-secondary">
            {notice}
          </p>
        )}

        <Button type="submit" size="lg" fullWidth disabled={!canSubmit}>
          {busy
            ? t().auth.working
            : mode === 'sign-in'
              ? t().auth.signIn
              : mode === 'sign-up'
                ? t().auth.createAccount
                : t().auth.sendResetLink}
        </Button>
      </form>

      {mode === 'reset' ? (
        <p className="text-center text-sm text-secondary">
          <button
            type="button"
            className="min-h-tap text-accent underline underline-offset-2"
            onClick={() => {
              switchTo('sign-in');
            }}
          >
            {t().auth.backToSignIn}
          </button>
        </p>
      ) : (
        <>
          <div className="flex items-center gap-3" aria-hidden="true">
            <span className="h-px flex-1 bg-subtle" />
            <span className="text-xs text-muted">{t().auth.or}</span>
            <span className="h-px flex-1 bg-subtle" />
          </div>

          {/* Above Google, the same size, in Apple's own colours: Apple's
              rules for the button, and the reason it exists (App Store
              Guideline 4.8). iOS app only. ADR-0201. */}
          {offersApple && (
            <button
              type="button"
              className={cx(
                'apple-sign-in inline-flex min-h-14 w-full items-center justify-center gap-2 px-6',
                'rounded-control text-lg font-medium select-none',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
                'disabled:cursor-not-allowed',
              )}
              disabled={busy}
              onClick={() => {
                void signInWithApple();
              }}
            >
              <AppleLogo />
              {t().auth.apple}
            </button>
          )}

          <Button
            variant="secondary"
            size="lg"
            fullWidth
            disabled={busy}
            onClick={() => {
              void signInWithGoogle();
            }}
          >
            {t().auth.google}
          </Button>

          {mode === 'sign-in' && (
            <p className="text-center text-sm text-secondary">
              <button
                type="button"
                className="min-h-tap text-accent underline underline-offset-2 disabled:text-muted"
                disabled={busy}
                onClick={() => {
                  switchTo('reset');
                }}
              >
                {t().auth.forgot}
              </button>
            </p>
          )}
        </>
      )}

      {/* What happens to an account's data, readable before there is one. */}
      <LegalLinks className="justify-center" />
    </main>
  );
}

/**
 * Apple's logo, which the button must carry. Sized to the title beside it and
 * drawn in its colour, so it is black on white and white on black with the
 * button.
 */
function AppleLogo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="currentColor">
      <path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701" />
    </svg>
  );
}

function ModeTab({
  selected,
  onSelect,
  children,
}: {
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly children: string;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      onClick={onSelect}
      className={cx(
        'min-h-tap flex-1 rounded-control text-sm font-medium transition-colors duration-150',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        selected ? 'bg-surface text-primary' : 'text-secondary',
      )}
    >
      {children}
    </button>
  );
}
