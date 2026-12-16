'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { getCurrentPushSubscription, registerServiceWorker } from '@/lib/pwa';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  role: 'SUPER_ADMIN' | 'OWNER' | 'OPERATOR';
  mfaEnabled?: boolean;
  mustChangePassword?: boolean;
  operatorCode?: string | null;
  country?: { id: string; code: string; name: string; dialCode: string } | null;
  agency?: { id: string; code: string; name: string; city: string } | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isOffline: boolean;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string, mfaCode?: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function purgeClientCaches() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('ut_cached_user_v1');
    sessionStorage.removeItem('ut_access_token');
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    }
  } catch {
    // ignore storage errors
  }
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within Providers');
  return ctx;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            retry: 1,
          },
        },
      }),
  );

  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOffline, setIsOffline] = useState(false);

  const refreshUser = useCallback(async () => {
    try {
      const me = await apiFetch<AuthUser>('/auth/me');
      setUser(me);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void registerServiceWorker();
    setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);

    const onOnline = () => {
      setIsOffline(false);
      void refreshUser();
      void queryClient.invalidateQueries();
    };
    const onOffline = () => setIsOffline(true);
    const onSessionExpired = () => {
      setUser(null);
      queryClient.clear();
      void purgeClientCaches();
    };

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('ut:session-expired', onSessionExpired);
    void refreshUser();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('ut:session-expired', onSessionExpired);
    };
  }, [queryClient, refreshUser]);

  const login = async (email: string, password: string, mfaCode?: string) => {
    const res = await apiFetch<{ user: AuthUser }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email,
        password,
        ...(mfaCode ? { mfaCode } : {}),
      }),
    });
    setUser(res.user);
    queryClient.clear();
    return res.user;
  };

  const logout = async () => {
    try {
      // Desabonner Web Push sur cet appareil avant deconnexion (H6 / C6)
      const sub = await getCurrentPushSubscription().catch(() => null);
      if (sub) {
        await apiFetch('/notifications/push/unsubscribe', {
          method: 'POST',
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error if session already expired
    }
    setUser(null);
    queryClient.clear();
    await purgeClientCaches();
  };

  return (
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider
        value={{ user, loading, isOffline, refreshUser, login, logout }}
      >
        {children}
      </AuthContext.Provider>
    </QueryClientProvider>
  );
}
