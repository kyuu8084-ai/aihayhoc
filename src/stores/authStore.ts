import { create } from 'zustand';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, logOutFirebase, signInWithGoogle } from '../lib/firebase';
import type { UserRole } from '../utils/examLogic';

export interface AuthUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  avatarUrl: string | null;
  leaderboardAnonymous?: boolean;
}

interface AuthState {
  user: AuthUser | null;
  sessionToken: string | null;
  authMode: 'local' | 'firebase' | null;
  loading: boolean;
  initialized: boolean;
  darkMode: boolean;
  initAuth: () => () => void;
  toggleDarkMode: () => void;
  loginWithEmail: (email: string, password: string) => Promise<AuthUser>;
  registerWithEmail: (payload: {
    name: string;
    email: string;
    password: string;
    role: 'STUDENT' | 'TEACHER' | 'PARENT';
  }) => Promise<AuthUser>;
  loginWithGooglePopup: () => Promise<AuthUser>;
  logout: () => Promise<void>;
  setUser: (user: AuthUser) => void;
  getAuthHeader: () => Promise<string | null>;
  apiFetch: (input: string, init?: RequestInit) => Promise<Response>;
}

const LOCAL_TOKEN_KEY = 'onthi247_local_token';

const readSavedLocalToken = (): string | null => {
  try {
    const raw = localStorage.getItem(LOCAL_TOKEN_KEY)?.trim() ?? '';
    if (!raw || raw === 'null' || raw === 'undefined' || raw.split('.').length !== 2) {
      if (raw) localStorage.removeItem(LOCAL_TOKEN_KEY);
      return null;
    }
    return raw;
  } catch {
    return null;
  }
};

const writeSavedLocalToken = (token: string | null) => {
  try {
    if (token) {
      localStorage.setItem(LOCAL_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(LOCAL_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
};

const getInitialDark = (): boolean => {
  try {
    return localStorage.getItem('onthi247_dark') === '1';
  } catch {
    return false;
  }
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  sessionToken: null,
  authMode: null,
  loading: true,
  initialized: false,
  darkMode: getInitialDark(),

  toggleDarkMode: () => {
    const next = !get().darkMode;
    set({ darkMode: next });
    try {
      localStorage.setItem('onthi247_dark', next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    if (next) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  },

  initAuth: () => {
    if (get().darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }

    let cancelled = false;
    const savedToken = readSavedLocalToken();
    if (savedToken) {
      fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${savedToken}` },
      })
        .then(async (res) => {
          if (cancelled) return;
          if (res.ok) {
            const data = (await res.json()) as { user: AuthUser };
            set({
              user: data.user,
              sessionToken: savedToken,
              authMode: 'local',
              loading: false,
              initialized: true,
            });
          } else {
            writeSavedLocalToken(null);
            set({ user: null, sessionToken: null, authMode: null, loading: false, initialized: true });
          }
        })
        .catch(() => {
          if (!cancelled) {
            set({ loading: false, initialized: true });
          }
        });
    }

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (readSavedLocalToken() || (get().authMode === 'local' && get().sessionToken)) {
        return;
      }
      if (fbUser) {
        try {
          const token = (await fbUser.getIdToken())?.trim();
          if (token && token.split('.').length === 3) {
            const res = await fetch('/api/auth/me', {
              headers: { Authorization: `Bearer ${token}` },
            });
            if (res.ok) {
              const data = (await res.json()) as { user: AuthUser };
              set({ user: data.user, authMode: 'firebase', loading: false, initialized: true });
              return;
            }
          }
        } catch (err) {
          console.error('Firebase user sync failed:', err);
        }
      }
      if (get().authMode !== 'local') {
        set({ user: null, authMode: null, loading: false, initialized: true });
      } else {
        set({ loading: false, initialized: true });
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  },

  loginWithEmail: async (email, password) => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Đăng nhập thất bại.');
    }
    writeSavedLocalToken(data.token);
    set({
      user: data.user,
      sessionToken: data.token,
      authMode: 'local',
      loading: false,
      initialized: true,
    });
    return data.user as AuthUser;
  },

  registerWithEmail: async (payload) => {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Đăng ký thất bại.');
    }
    writeSavedLocalToken(data.token);
    set({
      user: data.user,
      sessionToken: data.token,
      authMode: 'local',
      loading: false,
      initialized: true,
    });
    return data.user as AuthUser;
  },

  loginWithGooglePopup: async () => {
    const cred = await signInWithGoogle();
    const token = await cred.user.getIdToken();
    const res = await fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Không thể đồng bộ tài khoản Google.');
    }
    writeSavedLocalToken(null);
    set({
      user: data.user,
      sessionToken: null,
      authMode: 'firebase',
      loading: false,
      initialized: true,
    });
    return data.user as AuthUser;
  },

  logout: async () => {
    writeSavedLocalToken(null);
    try {
      await logOutFirebase();
    } catch {
      // ignore firebase signout error if not signed in via firebase
    }
    set({ user: null, sessionToken: null, authMode: null });
  },

  setUser: (user) => set({ user }),

  getAuthHeader: async () => {
    const { authMode, sessionToken } = get();
    if (authMode === 'local' && sessionToken && sessionToken.split('.').length === 2) {
      return `Bearer ${sessionToken}`;
    }
    await auth.authStateReady();
    if (auth.currentUser) {
      const token = (await auth.currentUser.getIdToken())?.trim();
      if (token && token.split('.').length === 3) {
        return `Bearer ${token}`;
      }
    }
    return null;
  },

  apiFetch: async (input, init = {}) => {
    const authHeader = await get().getAuthHeader();
    const headers = new Headers(init.headers);
    if (authHeader) {
      headers.set('Authorization', authHeader);
    }
    if (typeof init.body === 'string' && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(input, { ...init, headers });
  },
}));
