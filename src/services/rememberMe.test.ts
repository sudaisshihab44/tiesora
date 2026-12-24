import assert from 'node:assert/strict';
import { AUTH_STORAGE_KEY, endSignInFromClosedBrowser, setRememberMe } from './rememberMe';

/** A minimal browser: localStorage survives closing it, session cookies do not. */
export function runRememberMeTests(): void {
  const names = ['localStorage', 'document', 'window'] as const;
  const before = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name));
  const saved = new Map<string, string>();
  const cookies = new Map<string, string>();
  const fakes = {
    localStorage: {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
      removeItem: (key: string) => void saved.delete(key),
    },
    document: {
      get cookie() {
        return [...cookies].map(([key, value]) => `${key}=${value}`).join('; ');
      },
      set cookie(text: string) {
        const [key, value] = text.split(';')[0].split('=');
        if (/Max-Age=0/.test(text)) cookies.delete(key);
        else cookies.set(key, value);
      },
    },
    window: { location: { protocol: 'https:' } },
  };
  names.forEach((name) =>
    Object.defineProperty(globalThis, name, { value: fakes[name], configurable: true, writable: true }));

  try {
    const signIn = (remember: boolean) => {
      setRememberMe(remember);
      saved.set(AUTH_STORAGE_KEY, 'session');
    };
    const closeBrowser = () => cookies.clear();

    signIn(true);
    closeBrowser();
    assert.equal(endSignInFromClosedBrowser(), false);
    assert.ok(saved.has(AUTH_STORAGE_KEY), 'remembered: still signed in after closing');

    signIn(false);
    assert.equal(endSignInFromClosedBrowser(), false);
    assert.ok(saved.has(AUTH_STORAGE_KEY), 'not remembered: a reload or new tab stays signed in');
    closeBrowser();
    assert.equal(endSignInFromClosedBrowser(), true);
    assert.ok(!saved.has(AUTH_STORAGE_KEY), 'not remembered: signed out after closing');

    signIn(false);
    signIn(true);
    closeBrowser();
    endSignInFromClosedBrowser();
    assert.ok(saved.has(AUTH_STORAGE_KEY), 'ticking it later wins over an earlier choice');
  } finally {
    names.forEach((name, i) => {
      const old = before[i];
      if (old) Object.defineProperty(globalThis, name, old);
      else Reflect.deleteProperty(globalThis, name);
    });
  }
}
