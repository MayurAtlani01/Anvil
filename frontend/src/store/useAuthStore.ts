import { create } from 'zustand';
import type { AnvilProfile } from '@/background/authSession';
import { openAnvilAuthPortal } from '@/services/authPortal';
import { apiFetch } from '@/services/api/apiClient';

export type UserProfile = AnvilProfile;

/** Holds the profile only. Tokens never leave the background service worker. */
interface AuthState {
  user: UserProfile | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  signIn: (route?: '/login' | '/register') => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const PROFILE_KEY = 'anvil_user_profile';
let isListening = false;

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isAuthenticated: false,
  isLoading: false,
  error: null,

  hydrate: async () => {
    if (typeof chrome === 'undefined' || !chrome.runtime?.id) return;

    // The worker updates the stored profile on sign-in, sign-out and session expiry.
    if (!isListening) {
      isListening = true;
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !changes[PROFILE_KEY]) return;
        const user = (changes[PROFILE_KEY].newValue as UserProfile) || null;
        set({ user, isAuthenticated: Boolean(user) });
      });
    }

    const state = await chrome.runtime.sendMessage({ type: 'AUTH_GET_STATE' }).catch(() => null);
    set({ user: state?.profile ?? null, isAuthenticated: Boolean(state?.signedIn) });

    if (state?.signedIn) {
      const profile = await apiFetch<UserProfile>('/api/auth/me');
      if (profile) await chrome.storage.local.set({ [PROFILE_KEY]: profile });
    }
  },

  signIn: async (route = '/login') => {
    set({ isLoading: true, error: null });
    const result = await openAnvilAuthPortal(route);
    set(
      result.ok
        ? { isLoading: false, user: result.profile ?? null, isAuthenticated: true }
        : { isLoading: false, error: result.error || 'Sign-in failed.' }
    );
    return result.ok;
  },

  logout: async () => {
    await chrome.runtime.sendMessage({ type: 'AUTH_SIGN_OUT' }).catch(() => null);
    set({ user: null, isAuthenticated: false, error: null });
  },

  clearError: () => set({ error: null }),
}));
