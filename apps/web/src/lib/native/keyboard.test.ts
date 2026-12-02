import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * `listenForKeyboard` (ADR-0202): the root carries `data-keyboard="open"`
 * while the phone's keyboard is up, which is what hides the tab bar.
 */

type Listener = () => void;
const listeners = new Map<string, Listener>();
const removed: string[] = [];

vi.mock('@capacitor/keyboard', () => ({
  Keyboard: {
    addListener: (event: string, listener: Listener) => {
      listeners.set(event, listener);
      return Promise.resolve({
        remove: () => {
          removed.push(event);
          return Promise.resolve();
        },
      });
    },
  },
}));

const { listenForKeyboard } = await import('./shell.js');

interface FakeRoot {
  dataset: Record<string, string | undefined>;
}

function setUp(platform: string | null): FakeRoot {
  const root: FakeRoot = { dataset: {} };
  vi.stubGlobal('document', { documentElement: root });
  vi.stubGlobal('Capacitor', platform === null ? undefined : { getPlatform: () => platform });
  return root;
}

/** Waits for the dynamic import and both listeners to be registered. */
async function settle(): Promise<void> {
  await vi.waitFor(() => {
    expect(listeners.size).toBe(2);
  });
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('listenForKeyboard', () => {
  beforeEach(() => {
    listeners.clear();
    removed.length = 0;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('marks the root while the keyboard is up in the app', async () => {
    const root = setUp('ios');
    const stop = listenForKeyboard();
    await settle();

    listeners.get('keyboardWillShow')?.();
    expect(root.dataset['keyboard']).toBe('open');

    listeners.get('keyboardWillHide')?.();
    expect(root.dataset['keyboard']).toBeUndefined();

    stop();
  });

  it('works the same on Android', async () => {
    const root = setUp('android');
    const stop = listenForKeyboard();
    await settle();

    listeners.get('keyboardWillShow')?.();
    expect(root.dataset['keyboard']).toBe('open');
    stop();
  });

  it('stops listening and clears the mark when stopped', async () => {
    const root = setUp('ios');
    const stop = listenForKeyboard();
    await settle();
    listeners.get('keyboardWillShow')?.();

    stop();
    await settle();

    expect(root.dataset['keyboard']).toBeUndefined();
    expect(removed.sort()).toEqual(['keyboardWillHide', 'keyboardWillShow']);
  });

  it('removes listeners that arrive after it was already stopped', async () => {
    setUp('ios');
    const stop = listenForKeyboard();
    stop();
    await settle();

    expect(removed.sort()).toEqual(['keyboardWillHide', 'keyboardWillShow']);
  });

  it('does nothing in a browser tab', async () => {
    const root = setUp(null);
    const stop = listenForKeyboard();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(listeners.size).toBe(0);
    expect(root.dataset['keyboard']).toBeUndefined();
    stop();
  });
});
