'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  Cpu,
  KeyRound,
  LockOpen,
  LogOut,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch } from '@/lib/api';

interface OverviewResponse {
  kpis: {
    ownersTotal: number;
    ownersActive: number;
    operatorsTotal: number;
    operatorsActive: number;
    countriesTotal: number;
    agenciesTotal: number;
    corridorsActive: number;
    transfersTotal: number;
    transfersPaid: number;
    transfersToday: number;
    activeSessionsCount: number;
  };
  recentSecurityEvents: Array<{
    id: string;
    eventType: string;
    ipAddress: string | null;
    createdAt: string;
    details: Record<string, unknown> | null;
  }>;
  recentAudits: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    createdAt: string;
    actor?: {
      firstName: string;
      lastName: string;
      email: string;
      role: string;
    } | null;
  }>;
}

interface OwnerAccount {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  status: 'ACTIVE' | 'SUSPENDED' | 'BLOCKED' | 'INACTIVE';
  mfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  activeSessionsCount: number;
}

export default function SuperAdminPage() {
  const qc = useQueryClient();
  const { user, refreshUser } = useAuth();

  // Formulaire creation d'un nouveau Proprietaire
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');

  // Actions de controle sur un Proprietaire
  const [resetOwnerId, setResetOwnerId] = useState<string | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [banner, setBanner] = useState<string | null>(null);

  // MFA TOTP du compte Developpeur Super Admin
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaDisablePwd, setMfaDisablePwd] = useState('');

  // Test Meta WhatsApp Cloud API
  const [waTestPhone, setWaTestPhone] = useState('');

  const { data: overview } = useQuery({
    queryKey: ['superadmin-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/superadmin/overview'),
  });

  const { data: waStatus } = useQuery({
    queryKey: ['superadmin-whatsapp-status'],
    queryFn: () =>
      apiFetch<{
        configured: boolean;
        mode: 'template' | 'text';
        apiVersion: string;
        counts: { sent: number; failed: number; skipped: number };
        recentLogs: Array<{
          id: string;
          recipient: string;
          templateCode: string;
          status: string;
          errorMessage: string | null;
          createdAt: string;
        }>;
      }>('/notifications/whatsapp/status'),
  });

  const testWhatsApp = useMutation({
    mutationFn: () =>
      apiFetch<{ status: string; providerRef?: string; error?: string }>(
        '/notifications/whatsapp/test',
        {
          method: 'POST',
          body: JSON.stringify({ phone: waTestPhone }),
        },
      ),
    onSuccess: (res) => {
      setBanner(
        res.status === 'SENT'
          ? `Message WhatsApp de test envoyé (${res.providerRef ?? 'OK'}).`
          : `Test WhatsApp (${res.status}) : ${res.error ?? 'Vérifiez vos clés Meta dans .env.'}`,
      );
      void qc.invalidateQueries({ queryKey: ['superadmin-whatsapp-status'] });
    },
  });

  const { data: owners = [], isLoading: loadingOwners } = useQuery({
    queryKey: ['superadmin-owners'],
    queryFn: () => apiFetch<OwnerAccount[]>('/superadmin/owners'),
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['superadmin-overview'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-owners'] });
  };

  const createOwner = useMutation({
    mutationFn: () =>
      apiFetch('/superadmin/owners', {
        method: 'POST',
        body: JSON.stringify({ firstName, lastName, email, phone, password }),
      }),
    onSuccess: () => {
      setFirstName('');
      setLastName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setBanner('Nouveau compte Propriétaire créé avec succès.');
      refreshAll();
    },
  });

  const toggleStatus = useMutation({
    mutationFn: (p: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      apiFetch(`/superadmin/owners/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: p.status,
          reason:
            p.status === 'SUSPENDED'
              ? 'Suspension par le Super Admin Développeur'
              : 'Réactivation par le Super Admin Développeur',
        }),
      }),
    onSuccess: () => {
      setBanner('Statut du Propriétaire mis à jour.');
      refreshAll();
    },
  });

  const unlockOwner = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/superadmin/owners/${id}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Déverrouillage par le Super Admin' }),
      }),
    onSuccess: () => {
      setBanner('Compte Propriétaire déverrouillé.');
      refreshAll();
    },
  });

  const resetOwnerPwd = useMutation({
    mutationFn: (p: { id: string; newPassword: string }) =>
      apiFetch(`/superadmin/owners/${p.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          newPassword: p.newPassword,
          reason: 'Réinitialisation mot de passe par le Super Admin',
        }),
      }),
    onSuccess: () => {
      setResetOwnerId(null);
      setResetNewPwd('');
      setBanner('Mot de passe du Propriétaire réinitialisé et sessions révoquées.');
      refreshAll();
    },
  });

  const revokeSessions = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ revokedCount: number }>(`/superadmin/owners/${id}/revoke-sessions`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setBanner(`${res.revokedCount} session(s) révoquée(s) pour ce Propriétaire.`);
      refreshAll();
    },
  });

  const runExpiry = useMutation({
    mutationFn: () =>
      apiFetch<{ status: string; ranAt: string }>('/superadmin/maintenance/run-expiry', {
        method: 'POST',
      }),
    onSuccess: () => {
      setBanner('Maintenance des expirations exécutée avec succès.');
      refreshAll();
    },
  });

  const setupMfa = useMutation({
    mutationFn: () =>
      apiFetch<{ secret: string; qrDataUrl: string }>('/auth/mfa/setup', {
        method: 'POST',
      }),
    onSuccess: (d) => setMfaSetup(d),
  });

  const enableMfa = useMutation({
    mutationFn: () =>
      apiFetch('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaCode.trim() }),
      }),
    onSuccess: async () => {
      setMfaSetup(null);
      setMfaCode('');
      setBanner('MFA TOTP activée sur votre compte Super Admin.');
      await refreshUser();
    },
  });

  const disableMfa = useMutation({
    mutationFn: () =>
      apiFetch('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({ password: mfaDisablePwd }),
      }),
    onSuccess: async () => {
      setMfaDisablePwd('');
      setBanner('MFA TOTP désactivée.');
      await refreshUser();
    },
  });

  const kpis = overview?.kpis;
  const anyError =
    createOwner.error ||
    toggleStatus.error ||
    unlockOwner.error ||
    resetOwnerPwd.error ||
    revokeSessions.error ||
    runExpiry.error ||
    setupMfa.error ||
    enableMfa.error ||
    disableMfa.error ||
    testWhatsApp.error;

  return (
    <AppShell requiredRole="SUPER_ADMIN">
      <div className="space-y-6">
        {/* En-tete Espace Developpeur */}
        <section className="rounded-3xl bg-gradient-to-r from-[#1e1b4b] via-[#312e81] to-[#0a2558] text-white p-5 sm:p-7 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-violet-100 text-xs font-bold">
                <Cpu className="h-3.5 w-3.5" />
                Console Développeur — Contrôle Plateforme
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Bonjour {user?.firstName} {user?.lastName}
              </h1>
              <p className="text-xs sm:text-sm text-indigo-200">
                Espace réservé Super Admin ({user?.email}) : création et supervision des comptes Propriétaires, sécurité globale et maintenance système.
              </p>
            </div>
            <button
              type="button"
              onClick={() => runExpiry.mutate()}
              disabled={runExpiry.isPending}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-bold transition cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${runExpiry.isPending ? 'animate-spin' : ''}`} />
              Lancer maintenance expirations
            </button>
          </div>

          {kpis && (
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 mt-5">
              <div className="rounded-2xl bg-white/10 border border-white/15 p-3">
                <div className="text-[11px] text-indigo-200">Propriétaires</div>
                <div className="text-lg font-extrabold">
                  {kpis.ownersActive} / {kpis.ownersTotal}
                </div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 p-3">
                <div className="text-[11px] text-indigo-200">Opérateurs</div>
                <div className="text-lg font-extrabold">
                  {kpis.operatorsActive} / {kpis.operatorsTotal}
                </div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 p-3">
                <div className="text-[11px] text-indigo-200">Pays / Agences</div>
                <div className="text-lg font-extrabold">
                  {kpis.countriesTotal} / {kpis.agenciesTotal}
                </div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 p-3">
                <div className="text-[11px] text-indigo-200">Corridors actifs</div>
                <div className="text-lg font-extrabold">{kpis.corridorsActive}</div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 p-3">
                <div className="text-[11px] text-indigo-200">Transferts (auj.)</div>
                <div className="text-lg font-extrabold">
                  {kpis.transfersTotal}{' '}
                  <span className="text-xs font-semibold text-emerald-300">
                    (+{kpis.transfersToday})
                  </span>
                </div>
              </div>
              <div className="rounded-2xl bg-white/10 border border-white/15 p-3">
                <div className="text-[11px] text-indigo-200">Sessions actives</div>
                <div className="text-lg font-extrabold">{kpis.activeSessionsCount}</div>
              </div>
            </div>
          )}
        </section>

        {banner && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {banner}
            </span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="font-bold text-emerald-700 cursor-pointer"
            >
              ×
            </button>
          </div>
        )}

        {anyError && (
          <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
            {(anyError as ApiError).message}
          </div>
        )}

        {/* Gestion des Proprietaires */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createOwner.mutate();
            }}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 h-fit shadow-xs"
          >
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <UserPlus className="h-5 w-5 text-violet-600" />
              Créer un nouveau Propriétaire
            </div>
            <p className="text-xs text-slate-500">
              Un Propriétaire dispose de son espace <strong>/owner</strong> pour gérer ses opérateurs, corridors, caisses et rapports.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Prénom *"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
              <input
                required
                placeholder="Nom *"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </div>
            <input
              required
              type="email"
              placeholder="Adresse e-mail Propriétaire *"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <input
              required
              placeholder="Téléphone (+indicatif) *"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <input
              required
              type="password"
              minLength={10}
              placeholder="Mot de passe initial (10 car. min) *"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <button
              type="submit"
              disabled={createOwner.isPending}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#312e81] to-[#1d64f2] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {createOwner.isPending
                ? 'Création en cours...'
                : 'Créer le compte Propriétaire'}
            </button>
          </form>

          <div className="lg:col-span-2 space-y-3">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <Users className="h-5 w-5 text-violet-600" />
              Comptes Propriétaires enregistrés ({owners.length})
            </div>

            {loadingOwners ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
                Chargement des propriétaires...
              </div>
            ) : owners.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
                Aucun propriétaire enregistré pour le moment.
              </div>
            ) : (
              owners.map((owner) => {
                const isLocked = Boolean(
                  owner.lockedUntil && new Date(owner.lockedUntil) > new Date(),
                );
                return (
                  <div
                    key={owner.id}
                    className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-3 flex-wrap">
                      <div>
                        <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                          <span>
                            {owner.firstName} {owner.lastName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              owner.mfaEnabled
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {owner.mfaEnabled ? 'MFA Active' : 'Sans MFA'}
                          </span>
                          {isLocked && (
                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                              Verrouillé ({owner.failedLoginAttempts} échecs)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {owner.email} {owner.phone ? `• ${owner.phone}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Sessions actives : <strong>{owner.activeSessionsCount}</strong> •
                          Dernière connexion :{' '}
                          {owner.lastLoginAt
                            ? new Date(owner.lastLoginAt).toLocaleString('fr-FR')
                            : 'Jamais'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() =>
                            toggleStatus.mutate({
                              id: owner.id,
                              status: owner.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                            owner.status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-red-100 text-red-700'
                          }`}
                        >
                          {owner.status === 'ACTIVE'
                            ? 'Actif (Suspendre)'
                            : `${owner.status} (Activer)`}
                        </button>

                        {(isLocked || owner.failedLoginAttempts > 0) && (
                          <button
                            type="button"
                            onClick={() => unlockOwner.mutate(owner.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-50 text-[#1d64f2] border border-blue-200 cursor-pointer"
                          >
                            <LockOpen className="h-3.5 w-3.5" />
                            Déverrouiller
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setResetOwnerId((prev) =>
                              prev === owner.id ? null : owner.id,
                            );
                            setResetNewPwd('');
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          Réinitialiser MDP
                        </button>

                        {owner.activeSessionsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => revokeSessions.mutate(owner.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 cursor-pointer"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            Déconnecter
                          </button>
                        )}
                      </div>
                    </div>

                    {resetOwnerId === owner.id && (
                      <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row gap-2">
                        <input
                          type="password"
                          minLength={10}
                          placeholder="Nouveau mot de passe (10 caractères min.)"
                          value={resetNewPwd}
                          onChange={(e) => setResetNewPwd(e.target.value)}
                          className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          disabled={resetNewPwd.length < 10 || resetOwnerPwd.isPending}
                          onClick={() =>
                            resetOwnerPwd.mutate({
                              id: owner.id,
                              newPassword: resetNewPwd,
                            })
                          }
                          className="px-3.5 py-2 rounded-lg bg-[#0a2558] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                        >
                          Valider
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Meta WhatsApp Cloud API — Envoi automatique expediteur + beneficiaire */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <MessageCircle className="h-5 w-5 text-emerald-600" />
              Meta WhatsApp Cloud API (Envoi automatique Expéditeur & Bénéficiaire)
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                waStatus?.configured
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {waStatus?.configured
                ? `Actif (${waStatus.apiVersion} • mode ${waStatus.mode})`
                : 'En attente des clés Meta (.env)'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 text-xs">
              <div className="text-emerald-700">Envoyés (SENT)</div>
              <div className="text-lg font-extrabold text-emerald-800">
                {waStatus?.counts.sent ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-100 text-xs">
              <div className="text-amber-700">Ignorés (SKIPPED)</div>
              <div className="text-lg font-extrabold text-amber-800">
                {waStatus?.counts.skipped ?? 0}
              </div>
            </div>
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs">
              <div className="text-rose-700">Échecs (FAILED)</div>
              <div className="text-lg font-extrabold text-rose-800">
                {waStatus?.counts.failed ?? 0}
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5 bg-slate-50 p-4 rounded-xl">
            <input
              type="tel"
              placeholder="Tester vers un numéro WhatsApp (ex: +22370000001)"
              value={waTestPhone}
              onChange={(e) => setWaTestPhone(e.target.value)}
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={!waTestPhone.trim() || testWhatsApp.isPending}
              onClick={() => testWhatsApp.mutate()}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
            >
              {testWhatsApp.isPending ? 'Envoi...' : 'Tester WhatsApp'}
            </button>
          </div>
        </section>

        {/* Securite MFA du compte Super Admin */}
        <section
          id="mfa-security"
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <ShieldCheck className="h-5 w-5 text-violet-600" />
              Sécurité de votre compte Développeur (MFA TOTP)
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                user?.mfaEnabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {user?.mfaEnabled ? 'MFA Active' : 'MFA Inactive (recommandée)'}
            </span>
          </div>

          {!user?.mfaEnabled ? (
            !mfaSetup ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl">
                <p className="text-xs text-slate-600">
                  Protégez votre console Super Admin avec Google Authenticator / Apple Passwords.
                </p>
                <button
                  type="button"
                  onClick={() => setupMfa.mutate()}
                  className="px-4 py-2 rounded-xl bg-[#312e81] text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  Configurer MFA (QR Code)
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center bg-slate-50 p-4 rounded-xl">
                <div className="flex flex-col items-center gap-2">
                  <img
                    src={mfaSetup.qrDataUrl}
                    alt="QR Code MFA Super Admin"
                    className="w-40 h-40 rounded-xl border border-slate-200 bg-white p-2"
                  />
                  <div className="text-[11px] text-slate-500 text-center">
                    Clé :{' '}
                    <span className="font-mono font-bold text-slate-800 break-all">
                      {mfaSetup.secret}
                    </span>
                  </div>
                </div>
                <div className="space-y-3">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Code à 6 chiffres"
                    value={mfaCode}
                    onChange={(e) =>
                      setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm tracking-widest"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={mfaCode.length !== 6 || enableMfa.isPending}
                      onClick={() => enableMfa.mutate()}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      Activer la MFA
                    </button>
                    <button
                      type="button"
                      onClick={() => setMfaSetup(null)}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="flex flex-col sm:flex-row gap-2.5 bg-slate-50 p-4 rounded-xl">
              <input
                type="password"
                placeholder="Mot de passe actuel pour désactiver la MFA"
                value={mfaDisablePwd}
                onChange={(e) => setMfaDisablePwd(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <button
                type="button"
                disabled={!mfaDisablePwd || disableMfa.isPending}
                onClick={() => disableMfa.mutate()}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Désactiver la MFA
              </button>
            </div>
          )}
        </section>

        {/* Journaux Securite & Audit Global */}
        <div id="security-logs" className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <ShieldAlert className="h-5 w-5 text-rose-600" />
              Événements de sécurité récents
            </div>
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {(overview?.recentSecurityEvents ?? []).length === 0 ? (
                <p className="text-xs text-slate-500 py-4">Aucun événement de sécurité.</p>
              ) : (
                (overview?.recentSecurityEvents ?? []).map((ev) => (
                  <div key={ev.id} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-rose-700">
                        {ev.eventType}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(ev.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      IP : {ev.ipAddress ?? '—'}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <Activity className="h-5 w-5 text-[#1d64f2]" />
              Journal d&apos;audit plateforme (temps réel)
            </div>
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {(overview?.recentAudits ?? []).length === 0 ? (
                <p className="text-xs text-slate-500 py-4">Aucune entrée d&apos;audit.</p>
              ) : (
                (overview?.recentAudits ?? []).map((a) => (
                  <div key={a.id} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0a2558]">
                        {a.action}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {new Date(a.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {a.actor
                        ? `${a.actor.firstName} ${a.actor.lastName} (${a.actor.role})`
                        : 'Système'}{' '}
                      • {a.entityType}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
