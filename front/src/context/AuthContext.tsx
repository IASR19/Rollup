import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, refreshSession, type SessionUser, setAccessToken, setSessionExpiredHandler } from '@/shared/api/client';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, password: string, remember: boolean) => Promise<SessionUser>;
  /** Defines the password through an access link and opens the session. */
  acceptAccess: (token: string, password: string) => Promise<SessionUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  useEffect(() => {
    let cancelled = false;
    refreshSession()
      .then((session) => {
        if (!cancelled) setUser(session?.user ?? null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    setSessionExpiredHandler(() => {
      setUser(null);
      queryClient.clear();
    });
    return () => {
      cancelled = true;
      setSessionExpiredHandler(null);
    };
  }, [queryClient]);

  const login = useCallback(async (email: string, password: string, remember: boolean) => {
    const session = await api.publicPost<{
      accessToken: string;
      user: SessionUser;
    }>('/auth/login', { email, password, remember });
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const acceptAccess = useCallback(async (token: string, password: string) => {
    const session = await api.publicPost<{
      accessToken: string;
      user: SessionUser;
    }>('/auth/access/accept', { token, password });
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout');
    } finally {
      setAccessToken(null);
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const value = useMemo(() => ({ user, loading, login, acceptAccess, logout }), [user, loading, login, acceptAccess, logout]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}

const HOME: Record<SessionUser['role'], string> = {
  ADMIN: '/admin',
  PARTNER: '/parceiro',
  PMO: '/pmo',
};

export const homeForRole = (role: SessionUser['role']) => HOME[role] ?? '/entrar';
