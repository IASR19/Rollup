import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, refreshSession, type SessionUser, setAccessToken, setSessionExpiredHandler } from '@/shared/api/client';

interface AuthState {
  user: SessionUser | null;
  loading: boolean;
  login: (email: string, password: string, remember: boolean) => Promise<SessionUser>;
  /** Defines the password through an access link and opens the session. */
  acceptAccess: (token: string, password: string) => Promise<SessionUser>;
  /** First access: replaces the temporary password. Other sessions end, this one is renewed. */
  changePassword: (currentPassword: string, newPassword: string) => Promise<SessionUser>;
  /** Own password change, step 1: e-mails a confirmation code. */
  requestPasswordCode: () => Promise<{ email: string; expiresAt: string }>;
  /** Own password change, step 2: the e-mailed code confirms the new password. */
  confirmPasswordChange: (code: string, newPassword: string) => Promise<SessionUser>;
  /** Executor sign-up through a shared link; signs the person in. */
  signup: (data: SignupData) => Promise<SessionUser>;
  logout: () => Promise<void>;
  /** The guided tour was shown (started or skipped): it stops opening by itself, on any device. */
  markTutorialSeen: () => void;
}

export interface SignupData {
  token: string;
  name: string;
  email: string;
  password: string;
  document?: string;
  contactPhone?: string;
}

type SessionResponse = { accessToken: string; user: SessionUser };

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

  const changePassword = useCallback(async (currentPassword: string, newPassword: string) => {
    const session = await api.post<SessionResponse>('/auth/password', { currentPassword, newPassword });
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const requestPasswordCode = useCallback(
    () => api.post<{ email: string; expiresAt: string }>('/auth/password/code'),
    [],
  );

  const confirmPasswordChange = useCallback(async (code: string, newPassword: string) => {
    const session = await api.post<SessionResponse>('/auth/password/confirm', { code, newPassword });
    setAccessToken(session.accessToken);
    setUser(session.user);
    return session.user;
  }, []);

  const signup = useCallback(async (data: SignupData) => {
    const session = await api.publicPost<SessionResponse>('/auth/signup', data);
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

  const markTutorialSeen = useCallback(() => {
    setUser((u) => (u && !u.tutorialSeen ? { ...u, tutorialSeen: true } : u));
    // If this fails (network), the tour simply opens by itself again at the next sign-in.
    api.post('/auth/tutorial').catch(() => undefined);
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, acceptAccess, changePassword, requestPasswordCode, confirmPasswordChange, signup, logout, markTutorialSeen }),
    [user, loading, login, acceptAccess, changePassword, requestPasswordCode, confirmPasswordChange, signup, logout, markTutorialSeen],
  );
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
