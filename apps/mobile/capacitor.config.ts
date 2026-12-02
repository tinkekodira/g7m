import type { CapacitorConfig } from '@capacitor/cli';
import { KeyboardResize } from '@capacitor/keyboard';
import manifest from './package.json';

/**
 * Plugins that exist for iOS alone and stay out of the Android project.
 *
 * Sign in with Apple is offered only in the iOS app (ADR-0201). Left in, the
 * plugin would put Android Credential Manager, two activities and a permission
 * into the Android app for a button Android never shows.
 */
const IOS_ONLY_PLUGINS = ['@capgo/capacitor-social-login'];

/**
 * Every dependency but those, so a plugin added to package.json reaches
 * Android without anyone remembering a list. Capacitor ignores the names that
 * are not plugins.
 */
const ANDROID_PLUGINS = Object.keys(manifest.dependencies).filter(
  (name) => !IOS_ONLY_PLUGINS.includes(name),
);

/**
 * Capacitor shell config. Brief §4.1: this app stays thin — native
 * configuration only. Application code lives in apps/web and is copied in.
 */
const config: CapacitorConfig = {
  appId: 'app.g7m.trainer',
  appName: 'g7m',

  /**
   * The web build output, not a source directory. `pnpm sync` builds apps/web
   * first and then copies dist/ into the native projects. What lands inside
   * ios/ and android/ is generated and gitignored (see .gitignore).
   */
  webDir: '../web/dist',

  ios: {
    // Match --bg-base so there is no white flash between splash and first paint.
    backgroundColor: '#202429',
    // The app owns its own scrolling; the WebView bouncing over it feels wrong.
    scrollEnabled: true,
    contentInset: 'never',
  },

  plugins: {
    /**
     * The splash stays until the app takes it away (`hideSplash`, ADR-0074).
     * A timed splash is either too short — a blank screen while the database
     * opens — or too long, which makes a fast start look slow.
     */
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#202429',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
    },

    /**
     * The WebView shrinks when the keyboard opens, so the set being typed
     * stays above it rather than under it. `native` is the smoothest of the
     * iOS modes. On Android, Capacitor 8's built-in SystemBars plugin pads
     * the WebView for the keyboard itself; `resizeOnFullScreen` would resize
     * it a second time, and SystemBars warns at startup when it is set.
     *
     * Shrinking the WebView leaves the window behind it bare, and the window
     * is black: iOS 26's keyboard has rounded corners and a margin, and the
     * black showed through around it. `dom` paints the window in the page's
     * own background, read from the body each time the keyboard opens, so it
     * follows the light and dark themes (ADR-0202). The tab bar is hidden
     * while the keyboard is up (`listenForKeyboard` in the web app), so it
     * does not ride up on top of it.
     */
    Keyboard: {
      resize: KeyboardResize.Native,
      autoBackdropColor: 'dom',
    },

    /**
     * Apple's native sheet, and nothing else from this plugin (ADR-0201).
     *
     * Its sync hook reads this before `pod install` and takes the Google and
     * Facebook SDKs out of its pod, so they never enter the app. Google
     * sign-in keeps going through the system browser (ADR-0074); the Facebook
     * SDK would bring tracking code the privacy policy says the app has none
     * of.
     */
    SocialLogin: {
      providers: {
        apple: true,
        google: false,
        facebook: false,
        twitter: false,
      },
    },
  },

  android: {
    includePlugins: ANDROID_PLUGINS,
    backgroundColor: '#202429',
    // Brief §3: Android 12+ only, so no legacy WebView workarounds needed.
    allowMixedContent: false,
    captureInput: true,
  },

  server: {
    androidScheme: 'https',
  },
};

export default config;
