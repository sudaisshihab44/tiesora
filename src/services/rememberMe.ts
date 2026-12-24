/**
 * "Remember me" on the sign-in page.
 *
 * Ticked: the sign-in stays on this device until the person signs out.
 * Unticked: it ends when the browser is closed. A session cookie lives exactly
 * that long and is shared by all tabs, so it marks "this browser is still
 * open". If the cookie is gone at the next visit, the saved sign-in is removed
 * before the app can use it. The cookie holds no personal data.
 */
export const AUTH_STORAGE_KEY = 'tiesora_auth_v1';
const USER_KEY = 'kinroots_user_v1';
const UNTIL_CLOSED_KEY = 'tiesora_until_closed_v1';
const OPEN_COOKIE = 'tiesora_open';

const browserStillOpen = () =>
  document.cookie.split('; ').some((part) => part === `${OPEN_COOKIE}=1`);

/** Call right before signing in. */
export function setRememberMe(remember: boolean): void {
  try {
    if (remember) {
      clearRememberChoice();
      return;
    }
    localStorage.setItem(UNTIL_CLOSED_KEY, '1');
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${OPEN_COOKIE}=1; Path=/; SameSite=Lax${secure}`;
  } catch {
    // Storage can be unavailable in private modes.
  }
}

/** Back to the default. Call after signing out. */
export function clearRememberChoice(): void {
  try {
    localStorage.removeItem(UNTIL_CLOSED_KEY);
    document.cookie = `${OPEN_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  } catch {
    // Storage can be unavailable in private modes.
  }
}

/**
 * Removes a sign-in that was only meant to last until the browser closed.
 * Must run before the Supabase client is created, which reads the saved one.
 */
export function endSignInFromClosedBrowser(): boolean {
  try {
    if (!localStorage.getItem(UNTIL_CLOSED_KEY) || browserStillOpen()) return false;
    localStorage.removeItem(AUTH_STORAGE_KEY);
    localStorage.removeItem(USER_KEY);
    localStorage.removeItem(UNTIL_CLOSED_KEY);
    return true;
  } catch {
    return false;
  }
}
