'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeft,
  Bell,
  Home,
  LogOut,
  Server,
  ShieldCheck,
  User as UserIcon,
  WifiOff,
} from 'lucide-react';
import { UniTransferLogo } from './UniTransferLogo';
import { useAuth } from './providers';
import { apiFetch } from '@/lib/api';

interface AppShellProps {
  requiredRole: 'SUPER_ADMIN' | 'OWNER' | 'OPERATOR';
  title?: string;
  showBackToHome?: boolean;
  children: React.ReactNode;
}

function getHomeForRole(role: 'SUPER_ADMIN' | 'OWNER' | 'OPERATOR'): string {
  if (role === 'SUPER_ADMIN') return '/superadmin';
  if (role === 'OWNER') return '/owner';
  return '/operator';
}

export function AppShell({
  requiredRole,
  title,
  showBackToHome = false,
  children,
}: AppShellProps) {
  const { user, loading, isOffline, logout, refreshUser } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [saTab, setSaTab] = useState<string>('owners');
  const [pwdCurrent, setPwdCurrent] = useState('');
  const [pwdNext, setPwdNext] = useState('');
  const [pwdConfirm, setPwdConfirm] = useState('');
  const [pwdSaving, setPwdSaving] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  useEffect(() => {
    if (requiredRole !== 'SUPER_ADMIN' || typeof window === 'undefined') return;
    const syncFromUrl = () => {
      const t = new URLSearchParams(window.location.search).get('tab');
      if (t) setSaTab(t);
    };
    const onTabChange = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setSaTab(detail);
    };
    syncFromUrl();
    window.addEventListener('popstate', syncFromUrl);
    window.addEventListener('ut:superadmin-tab', onTabChange);
    return () => {
      window.removeEventListener('popstate', syncFromUrl);
      window.removeEventListener('ut:superadmin-tab', onTabChange);
    };
  }, [requiredRole]);

  const navigateSuperAdminTab = (tab: string) => {
    setSaTab(tab);
    if (typeof window !== 'undefined') {
      const url = `/superadmin?tab=${tab}`;
      window.history.replaceState(null, '', url);
      window.dispatchEvent(new CustomEvent('ut:superadmin-tab', { detail: tab }));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (pathname !== '/superadmin') {
      router.push(`/superadmin?tab=${tab}`);
    }
  };

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.replace('/login');
      } else if (user.role !== requiredRole) {
        router.replace(getHomeForRole(user.role));
      }
    }
  }, [loading, user, requiredRole, router]);

  const { data: notifData } = useQuery({
    queryKey: ['notifications-badge', user?.id],
    queryFn: () =>
      apiFetch<{ unreadCount: number }>('/notifications?limit=1'),
    enabled: Boolean(user) && !isOffline,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });

  if (loading || !user || user.role !== requiredRole) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#f3f6fb]">
        <div className="animate-pulse flex flex-col items-center gap-3">
          <div className="h-12 w-12 rounded-full bg-[#0a2558]/20" />
          <p className="text-sm font-medium text-slate-600">
            Chargement de votre espace UniTransfer...
          </p>
        </div>
      </div>
    );
  }

  const homeHref = getHomeForRole(requiredRole);
  const notifHref =
    requiredRole === 'SUPER_ADMIN'
      ? '/superadmin?tab=security'
      : requiredRole === 'OWNER'
        ? '/owner/notifications'
        : '/operator/notifications';
  const profileHref =
    requiredRole === 'SUPER_ADMIN'
      ? '/superadmin?tab=security'
      : requiredRole === 'OWNER'
        ? '/owner/settings'
        : '/operator/profile';
  const initials = `${user.firstName[0] ?? ''}${user.lastName[0] ?? ''}`.toUpperCase();
  const unreadCount = notifData?.unreadCount ?? 0;

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  const handleForcedPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError(null);
    if (pwdNext.length < 10) {
      setPwdError('Le nouveau mot de passe doit contenir au moins 10 caractères.');
      return;
    }
    if (pwdNext !== pwdConfirm) {
      setPwdError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setPwdSaving(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: pwdCurrent,
          newPassword: pwdNext,
        }),
      });
      setPwdCurrent('');
      setPwdNext('');
      setPwdConfirm('');
      await refreshUser();
    } catch (err) {
      setPwdError(
        err instanceof Error ? err.message : 'Erreur lors du changement de mot de passe',
      );
    } finally {
      setPwdSaving(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full max-w-full overflow-x-clip flex flex-col bg-[#f3f6fb] pb-20 md:pb-0">
      {/* Re-Audit N2 / N12 : changement de mot de passe obligatoire apres creation ou reinitialisation par un tiers */}
      {user.mustChangePassword && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleForcedPasswordChange}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200"
          >
            <div className="flex items-center gap-3">
              <span className="h-10 w-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-[#0a2558]">
                  Changement de mot de passe obligatoire
                </h2>
                <p className="text-xs text-slate-600">
                  Votre mot de passe initial ou réinitialisé doit être remplacé par un mot de passe personnel avant de continuer.
                </p>
              </div>
            </div>

            {pwdError && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                {pwdError}
              </div>
            )}

            <div className="space-y-2.5">
              <input
                type="password"
                required
                placeholder="Mot de passe actuel (temporaire) *"
                value={pwdCurrent}
                onChange={(e) => setPwdCurrent(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
              <input
                type="password"
                required
                minLength={10}
                placeholder="Nouveau mot de passe personnel (10 car. min.) *"
                value={pwdNext}
                onChange={(e) => setPwdNext(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
              <input
                type="password"
                required
                minLength={10}
                placeholder="Confirmer le nouveau mot de passe *"
                value={pwdConfirm}
                onChange={(e) => setPwdConfirm(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={handleLogout}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Déconnexion
              </button>
              <button
                type="submit"
                disabled={pwdSaving}
                className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {pwdSaving ? 'Mise à jour...' : 'Définir mon mot de passe'}
              </button>
            </div>
          </form>
        </div>
      )}
      {/* En-tete compact bleu marine avec safe-area iOS (Sans barre laterale — Decision UX v2.0) */}
      <header className="sticky top-0 z-40 bg-[#0a2558] text-white shadow-md w-full safe-top">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2.5 sm:gap-4 min-w-0">
            <Link
              href={homeHref}
              className="flex items-center gap-2 sm:gap-2.5 min-w-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded-lg"
            >
              <UniTransferLogo size={38} className="shrink-0 drop-shadow-sm sm:w-[42px] sm:h-[42px]" />
              <div className="leading-tight min-w-0">
                <div className="text-base sm:text-lg font-bold tracking-tight truncate">
                  UniTransfer
                </div>
                <div className="text-[10px] sm:text-[11px] text-blue-200 truncate">
                  Transferts internationaux
                </div>
              </div>
            </Link>

            {/* Badge pays / agence en lecture seule pour operateur (Section 4.2 & 12.7) */}
            {requiredRole === 'OPERATOR' && user.country && (
              <div
                className="hidden sm:flex items-center gap-2 bg-white/10 border border-white/15 px-3 py-1.5 rounded-full text-xs font-medium"
                title="Affectation pays et agence (lecture seule)"
              >
                <span className="px-1.5 py-0.5 rounded bg-blue-500/40 font-bold">
                  {user.country.code}
                </span>
                <span className="truncate max-w-[200px]">
                  {user.country.name}
                  {user.agency ? ` • ${user.agency.name}` : ''}
                </span>
              </div>
            )}

            {requiredRole === 'SUPER_ADMIN' && (
              <span className="hidden sm:inline-flex items-center gap-1.5 bg-violet-500/30 border border-violet-300/40 px-3 py-1 rounded-full text-xs font-semibold text-violet-100">
                Espace Développeur • Super Admin
              </span>
            )}

            {requiredRole === 'OWNER' && (
              <span className="hidden sm:inline-flex items-center gap-1.5 bg-blue-500/25 border border-blue-300/30 px-3 py-1 rounded-full text-xs font-semibold text-blue-100">
                Supervision Globale
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {requiredRole === 'SUPER_ADMIN' ? (
              <button
                type="button"
                onClick={() => navigateSuperAdminTab('security')}
                aria-label="Sécurité et journal Super Admin"
                className="relative p-2 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
              >
                <Bell className="h-5 w-5" />
              </button>
            ) : (
              <Link
                href={notifHref}
                aria-label={`Notifications (${unreadCount} non lues)`}
                className="relative p-2 rounded-full hover:bg-white/10 transition-colors"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
            )}

            {requiredRole === 'SUPER_ADMIN' ? (
              <button
                type="button"
                onClick={() => navigateSuperAdminTab('security')}
                className="hidden md:flex items-center gap-2.5 pl-2 pr-3 py-1 rounded-full hover:bg-white/10 transition-colors cursor-pointer"
              >
                <span className="h-9 w-9 rounded-full bg-violet-600 font-bold text-sm flex items-center justify-center">
                  {initials}
                </span>
                <div className="text-left leading-tight">
                  <div className="text-sm font-semibold">
                    {user.firstName} {user.lastName}
                  </div>
                  <div className="text-xs text-blue-200">Super Admin (Dev)</div>
                </div>
              </button>
            ) : (
              <Link
                href={profileHref}
                className="hidden md:flex items-center gap-2.5 pl-2 pr-3 py-1 rounded-full hover:bg-white/10 transition-colors"
              >
                <span className="h-9 w-9 rounded-full bg-blue-600 font-bold text-sm flex items-center justify-center">
                  {initials}
                </span>
                <div className="text-left leading-tight">
                  <div className="text-sm font-semibold">
                    {user.firstName} {user.lastName}
                  </div>
                  <div className="text-xs text-blue-200">
                    {user.role === 'OWNER' ? 'Propriétaire' : 'Opérateur'}
                  </div>
                </div>
              </Link>
            )}

            <button
              type="button"
              onClick={handleLogout}
              title="Déconnexion sécurisée"
              aria-label="Déconnexion sécurisée"
              className="p-2 rounded-full hover:bg-red-500/20 text-blue-100 hover:text-white transition-colors cursor-pointer"
            >
              <LogOut className="h-5 w-5" />
            </button>
          </div>
        </div>
      </header>

      {/* Bandeau Mode Hors Ligne (Section 18.5 : consultation cachee autorisee, aucune finalisation financiere hors ligne) */}
      {isOffline && (
        <div
          role="status"
          className="bg-amber-500 text-slate-950 px-4 py-2 text-xs font-bold flex items-center justify-center gap-2 text-center"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>
            Mode hors ligne actif — Consultation des données en cache disponible. Les validations financières reprendront au retour du réseau.
          </span>
        </div>
      )}

      {/* Contenu principal */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-5 min-w-0">
        {showBackToHome && (
          <div className="mb-4 sm:mb-5 flex items-center gap-2.5 sm:gap-3 flex-wrap">
            <Link
              href={homeHref}
              className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-[#0a2558] bg-white hover:bg-blue-50 border border-slate-200 px-3 py-2 rounded-xl shadow-xs transition-colors shrink-0"
            >
              <ArrowLeft className="h-4 w-4" />
              Accueil
            </Link>
            {title && (
              <h1 className="text-lg sm:text-2xl font-bold text-[#0a2558] leading-tight min-w-0 break-words">
                {title}
              </h1>
            )}
          </div>
        )}
        {children}
      </main>

      {/* Bandeau de reassurance securite (Fidele a Maquette_de_reference.jpeg) */}
      <footer className="max-w-7xl w-full mx-auto px-3 sm:px-6 pb-5 pt-2">
        <div className="rounded-2xl bg-gradient-to-r from-[#e8f0fe] via-[#eef4ff] to-[#dce8fc] border border-blue-100 px-4 sm:px-5 py-3 flex items-center gap-3">
          <span className="h-9 w-9 rounded-xl bg-[#0a2558] text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-bold text-[#0a2558]">
              Votre sécurité, notre priorité
            </div>
            <div className="text-[11px] sm:text-xs text-slate-600 leading-snug">
              Toutes vos opérations sont sécurisées, horodatées et tracées en temps réel.
            </div>
          </div>
        </div>
      </footer>

      {/* Barre de navigation basse mobile (Ancree bas avec safe-area iOS compact) */}
      <nav
        aria-label="Navigation mobile"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-slate-200 shadow-lg safe-bottom-nav"
      >
        {requiredRole === 'SUPER_ADMIN' ? (
          <div className="grid grid-cols-3 h-14">
            <button
              type="button"
              onClick={() => navigateSuperAdminTab('owners')}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium cursor-pointer ${
                saTab === 'owners' ? 'text-[#1d64f2]' : 'text-slate-500'
              }`}
            >
              <Home className="h-5 w-5" />
              Propriétaires
            </button>
            <button
              type="button"
              onClick={() => navigateSuperAdminTab('infrastructure')}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium cursor-pointer ${
                saTab === 'infrastructure' || saTab === 'sessions' || saTab === 'integrations'
                  ? 'text-[#1d64f2]'
                  : 'text-slate-500'
              }`}
            >
              <Server className="h-5 w-5" />
              Infrastructure
            </button>
            <button
              type="button"
              onClick={() => navigateSuperAdminTab('security')}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium cursor-pointer ${
                saTab === 'security' ? 'text-[#1d64f2]' : 'text-slate-500'
              }`}
            >
              <ShieldCheck className="h-5 w-5" />
              Sécurité
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 h-14">
            <Link
              href={homeHref}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium ${
                pathname === homeHref ? 'text-[#1d64f2]' : 'text-slate-500'
              }`}
            >
              <Home className="h-5 w-5" />
              Accueil
            </Link>
            <Link
              href={notifHref}
              className={`relative flex flex-col items-center justify-center gap-1 text-xs font-medium ${
                pathname === notifHref ? 'text-[#1d64f2]' : 'text-slate-500'
              }`}
            >
              <span className="relative">
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-2 min-w-[16px] h-[16px] px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </span>
              Notifications
            </Link>
            <Link
              href={profileHref}
              className={`flex flex-col items-center justify-center gap-1 text-xs font-medium ${
                pathname === profileHref ? 'text-[#1d64f2]' : 'text-slate-500'
              }`}
            >
              <UserIcon className="h-5 w-5" />
              {requiredRole === 'OWNER' ? 'Paramètres' : 'Profil'}
            </Link>
          </div>
        )}
      </nav>
    </div>
  );
}
