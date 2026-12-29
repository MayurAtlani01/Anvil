import type { SignInResult } from '@/background/authSession';

/** Open the ANVIL website sign-in. The background worker runs the PKCE flow and keeps the tokens. */
export async function openAnvilAuthPortal(route: '/login' | '/register' = '/login'): Promise<SignInResult> {
  try {
    const result: SignInResult | undefined = await chrome.runtime.sendMessage({ type: 'AUTH_SIGN_IN', route });
    return result ?? { ok: false, error: 'The extension did not respond. Please reload it and try again.' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Could not open the ANVIL ID sign-in page.' };
  }
}
