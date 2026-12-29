/** Connects the auth session to extension pages, content scripts and the ANVIL website. */
import { API_CONFIG_KEY, EndpointConfig } from '@/config/endpoints';
import { createAccountData } from './accountData';
import { AnvilProfile, createAuthSession } from './authSession';
import { tokenVault } from './tokenVault';

const PROFILE_KEY = 'anvil_user_profile';
/** Tokens stored by earlier versions, where content scripts could read them. */
const LEGACY_TOKEN_KEYS = ['anvil_auth_token', 'anvil_refresh_token'];

const accountData = createAccountData(chrome.storage.local);

const session = createAuthSession({
  vault: tokenVault,
  getConfig: async () => ((await chrome.storage.local.get(API_CONFIG_KEY))[API_CONFIG_KEY] as EndpointConfig) || {},
  setProfile: (profile) =>
    profile ? chrome.storage.local.set({ [PROFILE_KEY]: profile }) : chrome.storage.local.remove(PROFILE_KEY),
  switchData: (accountId) => accountData.switchTo(accountId),
  getRedirectUrl: () => chrome.identity.getRedirectURL('anvil-auth'),
  launchWebAuthFlow: (url) => chrome.identity.launchWebAuthFlow({ url, interactive: true }),
  fetch: (...args) => fetch(...args),
  now: () => Date.now(),
});

async function getAuthState(): Promise<{ signedIn: boolean; profile: AnvilProfile | null }> {
  const signedIn = await session.isSignedIn();
  const profile = signedIn ? (await chrome.storage.local.get(PROFILE_KEY))[PROFILE_KEY] : null;
  return { signedIn, profile: profile || null };
}

async function removeStaleState(): Promise<void> {
  await chrome.storage.local.remove(LEGACY_TOKEN_KEYS);
  if (!(await tokenVault.getRefresh())) await chrome.storage.local.remove(PROFILE_KEY);
}

export function registerAuthMessages(): void {
  removeStaleState().catch((err) => console.debug('[Anvil Auth] cleanup failed:', err));
  getAuthState()
    .then(({ profile }) => accountData.start(profile?.id ?? null))
    .catch((err) => console.debug('[Anvil Auth] account data failed:', err));

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id) return false;
    const reply = (work: Promise<unknown>) => {
      work.then(sendResponse, (err) => sendResponse({ success: false, ok: false, error: String(err?.message || err) }));
      return true;
    };

    if (message?.type === 'FORWARD_API_REQUEST') {
      const { method, body, upload } = message.options || {};
      return reply(session.request(String(message.path), { method, body, upload }));
    }
    if (message?.type === 'AUTH_GET_STATE') return reply(getAuthState());

    // Signing in and out is only accepted from the extension's own pages.
    if (!sender.url?.startsWith(chrome.runtime.getURL(''))) return false;
    if (message?.type === 'AUTH_SIGN_IN') return reply(session.signIn(message.route));
    if (message?.type === 'AUTH_SIGN_OUT') return reply(session.signOut().then(() => ({ ok: true })));
    return false;
  });

  // Website-initiated activation. Chrome only delivers messages from `externally_connectable`
  // origins, and no token is ever sent back: the extension runs its own PKCE flow.
  chrome.runtime.onMessageExternal?.addListener((message, sender, sendResponse) => {
    if (sender.id || !sender.tab) return false; // only websites, never another extension
    if (message?.type === 'ANVIL_EXTENSION_STATUS') {
      getAuthState().then(
        ({ signedIn, profile }) => sendResponse({ installed: true, signedIn, anvilId: profile?.anvilId }),
        () => sendResponse({ installed: true, signedIn: false })
      );
      return true;
    }
    if (message?.type === 'ANVIL_EXTENSION_SIGN_IN') {
      session.signIn().then(({ ok, profile, error }) => sendResponse({ ok, anvilId: profile?.anvilId, error }));
      return true;
    }
    return false;
  });
}
