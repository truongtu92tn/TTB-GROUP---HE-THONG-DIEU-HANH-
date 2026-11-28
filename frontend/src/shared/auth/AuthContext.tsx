import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { apiRequest, setCsrfToken } from '../api/client';
import type { AppStateData, AppUser, StateResponse } from '../types/ttb';

type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous' }
  | { status: 'authenticated'; user: AppUser; data: AppStateData };

interface AuthContextValue {
  auth: AuthState;
  refreshState: () => Promise<void>;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<AuthState>({ status: 'loading' });

  const refreshState = useCallback(async () => {
    try {
      const res = await apiRequest<StateResponse>('state');
      setCsrfToken(res.csrf);
      setAuth({ status: 'authenticated', user: res.user, data: res.data });
    } catch {
      setCsrfToken('');
      setAuth({ status: 'anonymous' });
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  const login = useCallback(
    async (username: string, password: string) => {
      await apiRequest('login', { username, password });
      await refreshState();
    },
    [refreshState],
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('logout', {});
    } finally {
      setCsrfToken('');
      setAuth({ status: 'anonymous' });
    }
  }, []);

  const value = useMemo(
    () => ({ auth, refreshState, login, logout }),
    [auth, refreshState, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth phải nằm trong AuthProvider');
  return ctx;
}
