'use client';

import React, { createContext, useContext, useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { apiFetch, setStoredToken } from '@/lib/api';
import { registerServiceWorker } from '@/lib/pwa';

export interface AuthUser {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  role: 'OWNER' | 'OPERATOR';
  operatorCode?: string | null;
  country?: { id: string; code: string; name: string; dialCode: string } | null;
  agency?: { id: string; code: string; name: string; city: string } | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  isOffline: boolean;
  refreshUser: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const CACHED_USER_KEY = 'ut_cached_user_v1';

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
            staleTime: 10_000,
            gcTime: 24 * 60 * 60 * 1000,
            networkMode: 'offlineFirst',
            retry: 1,
          },
        },
      }),
  );

  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [isOffline, setIsOffline] = useState(false);

  const refreshUser = async () => {
    try {
      const me = await apiFetch<AuthUser>('/auth/me');
      setUser(me);
      if (typeof window !== 'undefined') {
        localStorage.setItem(CACHED_USER_KEY, JSON.stringify(me));
      }
    } catch {
      // En mode hors ligne, on conserve la vue lecture seule du profil en cache
      if (typeof window !== 'undefined' && !navigator.onLine) {
        const cached = localStorage.getItem(CACHED_USER_KEY);
        if (cached) {
          try {
            setUser(JSON.parse(cached) as AuthUser);
            return;
          } catch {
            // ignore corrupted cache
          }
        }
      }
      setUser(null);
      setStoredToken(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void registerServiceWorker();
    setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);

    const onOnline = () => {
      setIsOffline(false);
      void refreshUser();
      void queryClient.invalidateQueries();
    };
    const onOffline = () => setIsOffline(true);

    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    void refreshUser();

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [queryClient]);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ accessToken: string; user: AuthUser }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
    );
    setStoredToken(res.accessToken);
    setUser(res.user);
    if (typeof window !== 'undefined') {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify(res.user));
    }
    queryClient.clear();
    return res.user;
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout error if session already expired
    }
    setStoredToken(null);
    if (typeof window !== 'undefined') {
      localStorage.removeItem(CACHED_USER_KEY);
    }
    setUser(null);
    queryClient.clear();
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
