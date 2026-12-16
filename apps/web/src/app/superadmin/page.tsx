'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Edit3,
  Globe,
  KeyRound,
  Lock,
  LockOpen,
  LogOut,
  MessageCircle,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch } from '@/lib/api';

type TabKey = 'owners' | 'infrastructure' | 'sessions' | 'integrations' | 'security';

interface OverviewResponse {
  kpis: {
    ownersTotal: number;
    ownersActive: number;
    ownersSuspended: number;
    ownersMfaEnabled: number;
    ownerActiveSessionsCount: number;
  };
  system: {
    databaseStatus: string;
    dbLatencyMs: number;
    nodeVersion: string;
    uptimeSeconds: number;
    memoryRssMb: number;
    memoryHeapMb: number;
    environment: string;
    webPushConfigured: boolean;
    whatsappConfigured: boolean;
    whatsappMode: string;
    whatsappApiVersion: string;
  };
  recentSuperAdminAudits: Array<{
    id: string;
    action: string;
    entityType: string;
    entityId: string;
    reason?: string | null;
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
  role: 'OWNER';
  status: 'ACTIVE' | 'SUSPENDED' | 'BLOCKED' | 'INACTIVE';
  mfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  activeSessionsCount: number;
}

interface AdminSessionRow {
  id: string;
  userId: string;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
  };
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${sec % 60}s`;
}

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  ACTIVE: { label: 'Actif', cls: 'bg-emerald-100 text-emerald-800' },
  SUSPENDED: { label: 'Suspendu', cls: 'bg-amber-100 text-amber-800' },
  BLOCKED: { label: 'Bloqué', cls: 'bg-red-100 text-red-700' },
  INACTIVE: { label: 'Inactif', cls: 'bg-slate-200 text-slate-700' },
};

export default function SuperAdminPage() {
  const qc = useQueryClient();
  const { user, refreshUser } = useAuth();

  const [activeTab, setActiveTab] = useState<TabKey>('owners');
  const [banner, setBanner] = useState<string | null>(null);

  const selectTab = (tab: TabKey) => {
    setActiveTab(tab);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/superadmin?tab=${tab}`);
      window.dispatchEvent(new CustomEvent('ut:superadmin-tab', { detail: tab }));
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const validTabs: TabKey[] = [
      'owners',
      'infrastructure',
      'sessions',
      'integrations',
      'security',
    ];
    const applyFromUrl = () => {
      const t = new URLSearchParams(window.location.search).get('tab') as TabKey | null;
      if (t && validTabs.includes(t)) setActiveTab(t);
    };
    const onExternalTab = (e: Event) => {
      const t = (e as CustomEvent<TabKey>).detail;
      if (t && validTabs.includes(t)) setActiveTab(t);
    };
    applyFromUrl();
    window.addEventListener('popstate', applyFromUrl);
    window.addEventListener('ut:superadmin-tab', onExternalTab);
    return () => {
      window.removeEventListener('popstate', applyFromUrl);
      window.removeEventListener('ut:superadmin-tab', onExternalTab);
    };
  }, []);

  // Filtres proprietaires
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Modale creation Proprietaire
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Modale edition complete d'un Proprietaire
  const [editingOwner, setEditingOwner] = useState<OwnerAccount | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editStatus, setEditStatus] = useState<OwnerAccount['status']>('ACTIVE');
  const [editResetMfa, setEditResetMfa] = useState(false);
  const [editReason, setEditReason] = useState('');

  // Modale reset mot de passe
  const [pwdTarget, setPwdTarget] = useState<OwnerAccount | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetReason, setResetReason] = useState('');

  // Filtre journal Super Admin
  const [auditSearch, setAuditSearch] = useState('');

  // MFA TOTP Super Admin
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaDisablePwd, setMfaDisablePwd] = useState('');
  const [mfaDisableCode, setMfaDisableCode] = useState('');

  // WhatsApp test
  const [waTestPhone, setWaTestPhone] = useState('');

  const { data: overview, refetch: refetchOverview } = useQuery({
    queryKey: ['superadmin-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/superadmin/overview'),
  });

  const { data: owners = [], isLoading: loadingOwners } = useQuery({
    queryKey: ['superadmin-owners', statusFilter, searchQuery],
    queryFn: () => {
      const params = new URLSearchParams();
      if (statusFilter) params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const qs = params.toString();
      return apiFetch<OwnerAccount[]>(`/superadmin/owners${qs ? `?${qs}` : ''}`);
    },
  });

  const { data: sessions = [], isLoading: loadingSessions } = useQuery({
    queryKey: ['superadmin-sessions'],
    queryFn: () => apiFetch<AdminSessionRow[]>('/superadmin/sessions?limit=60'),
    enabled: activeTab === 'sessions',
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['superadmin-audit-logs', auditSearch],
    queryFn: () =>
      apiFetch<OverviewResponse['recentSuperAdminAudits']>(
        `/superadmin/audit-logs?limit=60${auditSearch.trim() ? `&search=${encodeURIComponent(auditSearch.trim())}` : ''}`,
      ),
    enabled: activeTab === 'security',
  });

  const { data: waStatus } = useQuery({
    queryKey: ['superadmin-whatsapp-status'],
    queryFn: () =>
      apiFetch<{
        configured: boolean;
        provider: 'meta' | 'greenapi' | 'none';
        mode: 'template' | 'text';
        apiVersion: string;
        counts: { sent: number; failed: number; skipped: number };
        recentLogs: Array<{
          id: string;
          recipient: string;
          templateCode: string | null;
          status: string;
          errorMessage: string | null;
          createdAt: string;
        }>;
      }>('/notifications/whatsapp/status'),
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['superadmin-overview'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-owners'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-sessions'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-audit-logs'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-whatsapp-status'] });
  };

  const openEditModal = (owner: OwnerAccount) => {
    setEditingOwner(owner);
    setEditFirstName(owner.firstName);
    setEditLastName(owner.lastName);
    setEditEmail(owner.email);
    setEditPhone(owner.phone ?? '');
    setEditStatus(owner.status);
    setEditResetMfa(false);
    setEditReason('');
  };

  const createOwner = useMutation({
    mutationFn: () =>
      apiFetch('/superadmin/owners', {
        method: 'POST',
        body: JSON.stringify({
          firstName: newFirstName,
          lastName: newLastName,
          email: newEmail,
          phone: newPhone,
          password: newPassword,
        }),
      }),
    onSuccess: () => {
      setShowCreateModal(false);
      setNewFirstName('');
      setNewLastName('');
      setNewEmail('');
      setNewPhone('');
      setNewPassword('');
      setBanner('Nouveau compte Propriétaire créé avec succès.');
      refreshAll();
    },
  });

  const updateOwner = useMutation({
    mutationFn: () => {
      if (!editingOwner) throw new Error('Aucun propriétaire sélectionné');
      return apiFetch(`/superadmin/owners/${editingOwner.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: editFirstName,
          lastName: editLastName,
          email: editEmail,
          phone: editPhone.trim() || null,
          status: editStatus,
          resetMfa: editResetMfa,
          reason: editReason.trim() || undefined,
        }),
      });
    },
    onSuccess: () => {
      setEditingOwner(null);
      setBanner('Compte Propriétaire modifié et audité avec succès.');
      refreshAll();
    },
  });

  const quickStatus = useMutation({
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
      setBanner('Statut du compte Propriétaire mis à jour.');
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

  const resetPwd = useMutation({
    mutationFn: () => {
      if (!pwdTarget) throw new Error('Aucun propriétaire sélectionné');
      return apiFetch(`/superadmin/owners/${pwdTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          newPassword: resetNewPwd,
          reason: resetReason.trim() || 'Réinitialisation mot de passe par Super Admin',
        }),
      });
    },
    onSuccess: () => {
      setPwdTarget(null);
      setResetNewPwd('');
      setResetReason('');
      setBanner('Mot de passe réinitialisé et sessions actives du Propriétaire révoquées.');
      refreshAll();
    },
  });

  const revokeOwnerSessions = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ revokedCount: number }>(`/superadmin/owners/${id}/revoke-sessions`, {
        method: 'POST',
      }),
    onSuccess: (res) => {
      setBanner(`${res.revokedCount} session(s) révoquée(s).`);
      refreshAll();
    },
  });

  const revokeSingleSession = useMutation({
    mutationFn: (sessionId: string) =>
      apiFetch(`/superadmin/sessions/${sessionId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setBanner('Session coupée à distance.');
      refreshAll();
    },
  });

  const runExpiry = useMutation({
    mutationFn: () =>
      apiFetch<{ status: string; ranAt: string }>('/superadmin/maintenance/run-expiry', {
        method: 'POST',
      }),
    onSuccess: () => {
      setBanner('Maintenance technique des expirations exécutée.');
      refreshAll();
    },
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
          ? `Test WhatsApp envoyé (${res.providerRef ?? 'OK'}).`
          : `Test WhatsApp (${res.status}) : ${res.error ?? 'Vérifiez vos clés Meta dans .env.'}`,
      );
      refreshAll();
    },
  });

  const setupMfa = useMutation({
    mutationFn: () =>
      apiFetch<{ secret: string; qrDataUrl: string }>('/auth/mfa/setup', { method: 'POST' }),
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
      setBanner('MFA TOTP activée sur votre compte Développeur.');
      await refreshUser();
    },
  });

  const disableMfa = useMutation({
    mutationFn: () =>
      apiFetch('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({
          password: mfaDisablePwd,
          code: mfaDisableCode.trim(),
        }),
      }),
    onSuccess: async () => {
      setMfaDisablePwd('');
      setMfaDisableCode('');
      setBanner('MFA TOTP désactivée.');
      await refreshUser();
    },
  });

  const kpis = overview?.kpis;
  const sys = overview?.system;
  const anyError =
    createOwner.error ||
    updateOwner.error ||
    quickStatus.error ||
    unlockOwner.error ||
    resetPwd.error ||
    revokeOwnerSessions.error ||
    revokeSingleSession.error ||
    runExpiry.error ||
    testWhatsApp.error ||
    setupMfa.error ||
    enableMfa.error ||
    disableMfa.error;

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; badge?: number }> = [
    { key: 'owners', label: 'Propriétaires', icon: <Users className="h-4 w-4" />, badge: kpis?.ownersTotal },
    { key: 'infrastructure', label: 'Infrastructure', icon: <Server className="h-4 w-4" /> },
    { key: 'sessions', label: 'Sessions Admin', icon: <MonitorSmartphone className="h-4 w-4" />, badge: kpis?.ownerActiveSessionsCount },
    { key: 'integrations', label: 'WhatsApp & API', icon: <MessageCircle className="h-4 w-4" /> },
    { key: 'security', label: 'Sécurité & Journal Dev', icon: <ShieldCheck className="h-4 w-4" /> },
  ];

  return (
    <AppShell requiredRole="SUPER_ADMIN">
      <div className="space-y-5">
        {/* Bandeau Console Developpeur — Confidentialite stricte */}
        <section className="rounded-3xl bg-gradient-to-br from-[#090d1f] via-[#131d47] to-[#0a2558] text-white p-5 sm:p-6 shadow-lg border border-indigo-900/50">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/40 text-violet-100 text-[11px] font-bold">
                  <Cpu className="h-3.5 w-3.5" />
                  Control Plane • Super Admin
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/10 border border-white/15 text-slate-200 text-[11px] font-semibold">
                  <Lock className="h-3 w-3 text-emerald-300" />
                  Confidentialité métier isolée
                </span>
                {sys && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-semibold">
                    <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                    Supabase {sys.dbLatencyMs} ms • Uptime {formatUptime(sys.uptimeSeconds)}
                  </span>
                )}
              </div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                Console Développeur UniTransfer
              </h1>
              <p className="text-xs text-slate-300">
                Gestion des comptes Propriétaires et santé technique de la plateforme — aucun accès aux opérateurs ni aux activités financières des clients.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 hover:opacity-95 text-white text-xs font-bold shadow-md cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Nouveau Propriétaire
              </button>
              <button
                type="button"
                onClick={() => runExpiry.mutate()}
                disabled={runExpiry.isPending}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${runExpiry.isPending ? 'animate-spin' : ''}`} />
                Maintenance
              </button>
            </div>
          </div>

          {kpis && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mt-5">
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Propriétaires total</div>
                <div className="text-lg font-extrabold">{kpis.ownersTotal}</div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Actifs</div>
                <div className="text-lg font-extrabold text-emerald-300">{kpis.ownersActive}</div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Suspendus / Bloqués</div>
                <div className="text-lg font-extrabold text-amber-300">{kpis.ownersSuspended}</div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Protégés par MFA</div>
                <div className="text-lg font-extrabold">{kpis.ownersMfaEnabled} / {kpis.ownersTotal}</div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Sessions Admin</div>
                <div className="text-lg font-extrabold">{kpis.ownerActiveSessionsCount}</div>
              </div>
            </div>
          )}
        </section>

        {/* Barre d'onglets */}
        <nav className="bg-white rounded-2xl border border-slate-200 p-1.5 flex items-center gap-1 overflow-x-auto shadow-xs">
          {tabs.map((t) => {
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => selectTab(t.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  active ? 'bg-[#0a2558] text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {t.icon}
                {t.label}
                {t.badge !== undefined && t.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-200 text-slate-700'
                    }`}
                  >
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {banner && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {banner}
            </span>
            <button type="button" onClick={() => setBanner(null)} className="font-bold text-emerald-700 cursor-pointer">
              ×
            </button>
          </div>
        )}
        {anyError && (
          <div className="p-3.5 rounded-2xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
            {(anyError as ApiError).message}
          </div>
        )}

        {/* ==================== ONGLET 1 : PROPRIETAIRES UNIQUEMENT ==================== */}
        {activeTab === 'owners' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center gap-3 justify-between bg-slate-50/70">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher un Propriétaire (nom, e-mail, téléphone)..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#1d64f2]"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
              >
                <option value="">Tous les statuts</option>
                <option value="ACTIVE">Actifs</option>
                <option value="SUSPENDED">Suspendus</option>
                <option value="BLOCKED">Bloqués</option>
                <option value="INACTIVE">Inactifs</option>
              </select>
            </div>

            {loadingOwners ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chargement des comptes Propriétaires...
              </div>
            ) : owners.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Aucun compte Propriétaire trouvé.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {owners.map((owner) => {
                  const statusInfo = STATUS_BADGE[owner.status] ?? STATUS_BADGE.ACTIVE;
                  const isLocked = Boolean(
                    owner.lockedUntil && new Date(owner.lockedUntil) > new Date(),
                  );

                  return (
                    <div
                      key={owner.id}
                      className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 hover:bg-slate-50/70 transition"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">
                            {owner.firstName} {owner.lastName}
                          </span>
                          <span className="px-2 py-0.5 rounded-full border bg-blue-100 text-blue-800 border-blue-200 text-[10px] font-bold">
                            Propriétaire
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusInfo.cls}`}>
                            {statusInfo.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              owner.mfaEnabled
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-500'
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
                        <div className="text-xs text-slate-600 break-all">
                          {owner.email}
                          {owner.phone ? ` • ${owner.phone}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-3 flex-wrap">
                          <span>
                            Sessions actives : <strong className="text-slate-600">{owner.activeSessionsCount}</strong>
                          </span>
                          <span>
                            Créé le : {new Date(owner.createdAt).toLocaleDateString('fr-FR')}
                          </span>
                          <span>
                            Dernière connexion :{' '}
                            {owner.lastLoginAt
                              ? new Date(owner.lastLoginAt).toLocaleString('fr-FR')
                              : 'Jamais'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(owner)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0a2558] text-white text-xs font-bold hover:bg-[#14377a] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Modifier
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            quickStatus.mutate({
                              id: owner.id,
                              status: owner.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                            })
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                            owner.status === 'ACTIVE'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                              : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                          }`}
                        >
                          {owner.status === 'ACTIVE' ? 'Suspendre' : 'Activer'}
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setPwdTarget(owner);
                            setResetNewPwd('');
                            setResetReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          MDP
                        </button>

                        {(isLocked || owner.failedLoginAttempts > 0) && (
                          <button
                            type="button"
                            onClick={() => unlockOwner.mutate(owner.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#1d64f2] border border-blue-200 text-xs font-bold cursor-pointer"
                          >
                            <LockOpen className="h-3.5 w-3.5" />
                            Déverrouiller
                          </button>
                        )}

                        {owner.activeSessionsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => revokeOwnerSessions.mutate(owner.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            Couper
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ==================== ONGLET 2 : INFRASTRUCTURE TECHNIQUE ==================== */}
        {activeTab === 'infrastructure' && sys && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-[#0a2558] flex items-center gap-2">
                  <Database className="h-4 w-4 text-emerald-600" />
                  Base PostgreSQL (Supabase)
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  Connectée
                </span>
              </div>
              <dl className="text-xs space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <dt>Latence ping SQL</dt>
                  <dd className="font-mono font-bold text-slate-900">{sys.dbLatencyMs} ms</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Isolation RLS</dt>
                  <dd className="font-bold text-emerald-700">100% tables protégées</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Données clients / métier</dt>
                  <dd className="font-bold text-slate-900">Cloisonnées (non exposées)</dd>
                </div>
              </dl>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-[#0a2558] flex items-center gap-2">
                  <Server className="h-4 w-4 text-blue-600" />
                  Runtime API NestJS
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] font-bold uppercase">
                  {sys.environment}
                </span>
              </div>
              <dl className="text-xs space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <dt>Version Node.js</dt>
                  <dd className="font-mono font-bold text-slate-900">{sys.nodeVersion}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Uptime serveur</dt>
                  <dd className="font-mono font-bold text-slate-900">{formatUptime(sys.uptimeSeconds)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Mémoire (RSS / Heap)</dt>
                  <dd className="font-mono font-bold text-slate-900">
                    {sys.memoryRssMb} Mo / {sys.memoryHeapMb} Mo
                  </dd>
                </div>
              </dl>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-[#0a2558] flex items-center gap-2">
                  <Globe className="h-4 w-4 text-violet-600" />
                  Services & Intégrations
                </span>
                <button
                  type="button"
                  onClick={() => void refetchOverview()}
                  className="text-xs font-bold text-[#1d64f2] hover:underline cursor-pointer"
                >
                  Actualiser
                </button>
              </div>
              <dl className="text-xs space-y-1.5 text-slate-600">
                <div className="flex justify-between">
                  <dt>Web Push (VAPID)</dt>
                  <dd className={`font-bold ${sys.webPushConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {sys.webPushConfigured ? 'Actif' : 'Non configuré'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Meta WhatsApp Cloud API</dt>
                  <dd className={`font-bold ${sys.whatsappConfigured ? 'text-emerald-700' : 'text-amber-700'}`}>
                    {sys.whatsappConfigured ? `Actif (${sys.whatsappApiVersion})` : 'En attente clés .env'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Mode WhatsApp</dt>
                  <dd className="font-mono font-bold text-slate-900">{sys.whatsappMode}</dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* ==================== ONGLET 3 : SESSIONS ADMIN UNIQUEMENT ==================== */}
        {activeTab === 'sessions' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="font-bold text-sm text-[#0a2558]">
                Sessions actives — Propriétaires & Super Admin ({sessions.length})
              </div>
              <button type="button" onClick={refreshAll} className="text-xs font-bold text-[#1d64f2] hover:underline cursor-pointer">
                Rafraîchir
              </button>
            </div>
            {loadingSessions ? (
              <div className="p-8 text-center text-sm text-slate-500">Chargement des sessions...</div>
            ) : sessions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">Aucune session active.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {sessions.map((s) => (
                  <div
                    key={s.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <strong className="text-slate-900">
                          {s.user.firstName} {s.user.lastName}
                        </strong>
                        <span
                          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${
                            s.user.role === 'SUPER_ADMIN'
                              ? 'bg-violet-100 text-violet-800 border-violet-200'
                              : 'bg-blue-100 text-blue-800 border-blue-200'
                          }`}
                        >
                          {s.user.role === 'SUPER_ADMIN' ? 'Super Admin' : 'Propriétaire'}
                        </span>
                        <span className="text-slate-500">{s.user.email}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 truncate max-w-2xl">
                        IP : <span className="font-mono">{s.ipAddress ?? '—'}</span> •{' '}
                        {s.userAgent ?? 'Appareil inconnu'}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Ouverte : {new Date(s.createdAt).toLocaleString('fr-FR')} • Expire :{' '}
                        {new Date(s.expiresAt).toLocaleString('fr-FR')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => revokeSingleSession.mutate(s.id)}
                      disabled={revokeSingleSession.isPending}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-bold hover:bg-rose-100 cursor-pointer shrink-0"
                    >
                      <LogOut className="h-3.5 w-3.5" />
                      Révoquer
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ==================== ONGLET 4 : WHATSAPP & API (SANS DONNEES CLIENTS) ==================== */}
        {activeTab === 'integrations' && (
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2 font-bold text-[#0a2558]">
                <MessageCircle className="h-5 w-5 text-emerald-600" />
                WhatsApp Automatique (Green-API / Meta Cloud API)
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  waStatus?.configured ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                }`}
              >
                {waStatus?.configured
                  ? `Actif — ${waStatus.provider === 'greenapi' ? 'Green-API' : `Meta ${waStatus.apiVersion}`} (${waStatus.mode})`
                  : 'En attente des clés Green-API ou Meta (.env)'}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 text-xs">
                <div className="text-emerald-700">Envoyés (total plateforme)</div>
                <div className="text-lg font-extrabold text-emerald-800">{waStatus?.counts.sent ?? 0}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-100 text-xs">
                <div className="text-amber-700">Ignorés</div>
                <div className="text-lg font-extrabold text-amber-800">{waStatus?.counts.skipped ?? 0}</div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs">
                <div className="text-rose-700">Échecs techniques</div>
                <div className="text-lg font-extrabold text-rose-800">{waStatus?.counts.failed ?? 0}</div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5 bg-slate-50 p-4 rounded-xl">
              <input
                type="tel"
                placeholder="Tester l'API vers votre numéro (ex: +22370000001)"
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

            {(waStatus?.recentLogs ?? []).length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700">Derniers tests techniques WhatsApp</div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {(waStatus?.recentLogs ?? []).map((log) => (
                    <div key={log.id} className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-slate-800">{log.recipient}</span>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            {log.status}
                          </span>
                        </div>
                        {log.errorMessage && <div className="text-[11px] text-rose-700">{log.errorMessage}</div>}
                      </div>
                      <span className="text-[10px] text-slate-400">
                        {new Date(log.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}

        {/* ==================== ONGLET 5 : SECURITE DEV & JOURNAL SUPER ADMIN ==================== */}
        {activeTab === 'security' && (
          <div className="space-y-5">
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 shadow-xs">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 font-bold text-[#0a2558]">
                  <ShieldCheck className="h-5 w-5 text-violet-600" />
                  Double authentification (MFA TOTP) de votre compte Développeur
                </div>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-bold ${
                    user?.mfaEnabled ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {user?.mfaEnabled ? 'MFA Active' : 'MFA Inactive (recommandée)'}
                </span>
              </div>

              {!user?.mfaEnabled ? (
                !mfaSetup ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl">
                    <p className="text-xs text-slate-600">
                      Protégez l&apos;accès Super Admin avec Google Authenticator / Apple Passwords.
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
                        Clé : <span className="font-mono font-bold text-slate-800 break-all">{mfaSetup.secret}</span>
                      </div>
                    </div>
                    <div className="space-y-3">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="Code à 6 chiffres"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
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
                    placeholder="Mot de passe actuel *"
                    value={mfaDisablePwd}
                    onChange={(e) => setMfaDisablePwd(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Code MFA (6 chiffres) *"
                    value={mfaDisableCode}
                    onChange={(e) =>
                      setMfaDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="w-full sm:w-44 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs tracking-widest"
                  />
                  <button
                    type="button"
                    disabled={
                      !mfaDisablePwd || mfaDisableCode.length !== 6 || disableMfa.isPending
                    }
                    onClick={() => disableMfa.mutate()}
                    className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                  >
                    Désactiver la MFA
                  </button>
                </div>
              )}
            </section>

            {/* Journal STRICTEMENT limite aux actions Super Admin */}
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 font-bold text-sm text-[#0a2558]">
                  <Activity className="h-4 w-4 text-[#1d64f2]" />
                  Journal de vos actions Super Admin (isolé des activités métier)
                </div>
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filtrer action..."
                  className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs w-44"
                />
              </div>
              <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                {auditLogs.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Aucune action enregistrée.</p>
                ) : (
                  auditLogs.map((a) => (
                    <div key={a.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#0a2558]">{a.action}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(a.createdAt).toLocaleString('fr-FR')}
                        </span>
                      </div>
                      {a.reason && <div className="text-[11px] text-slate-600">{a.reason}</div>}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ==================== MODALE : CREER UN PROPRIETAIRE ==================== */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createOwner.mutate();
            }}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#0a2558]">Créer un nouveau Propriétaire</h2>
              <button type="button" onClick={() => setShowCreateModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input required placeholder="Prénom *" value={newFirstName} onChange={(e) => setNewFirstName(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
              <input required placeholder="Nom *" value={newLastName} onChange={(e) => setNewLastName(e.target.value)} className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
            </div>
            <input required type="email" placeholder="Adresse e-mail *" value={newEmail} onChange={(e) => setNewEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
            <input required placeholder="Téléphone (+indicatif) *" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
            <input required type="password" minLength={10} placeholder="Mot de passe initial (10 caractères min.) *" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setShowCreateModal(false)} className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer">
                Annuler
              </button>
              <button type="submit" disabled={createOwner.isPending} className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                {createOwner.isPending ? 'Création...' : 'Créer le Propriétaire'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODALE : MODIFIER UN PROPRIETAIRE ==================== */}
      {editingOwner && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateOwner.mutate();
            }}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 my-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#0a2558]">Modifier le compte Propriétaire</h2>
                <p className="text-[11px] text-slate-500 font-mono">{editingOwner.email}</p>
              </div>
              <button type="button" onClick={() => setEditingOwner(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Prénom *</label>
                <input required value={editFirstName} onChange={(e) => setEditFirstName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Nom *</label>
                <input required value={editLastName} onChange={(e) => setEditLastName(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Adresse e-mail *</label>
                <input required type="email" value={editEmail} onChange={(e) => setEditEmail(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Téléphone</label>
                <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} placeholder="+223..." className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Statut du compte</label>
              <select
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as OwnerAccount['status'])}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
              >
                <option value="ACTIVE">Actif</option>
                <option value="SUSPENDED">Suspendu</option>
                <option value="BLOCKED">Bloqué</option>
                <option value="INACTIVE">Inactif</option>
              </select>
            </div>

            {editingOwner.mfaEnabled && (
              <label className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 cursor-pointer">
                <input type="checkbox" checked={editResetMfa} onChange={(e) => setEditResetMfa(e.target.checked)} />
                Réinitialiser / désactiver la MFA TOTP (secours perte de téléphone)
              </label>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Motif de modification</label>
              <input value={editReason} onChange={(e) => setEditReason(e.target.value)} placeholder="ex: Correction e-mail ou téléphone" className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            </div>

            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setEditingOwner(null)} className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer">
                Annuler
              </button>
              <button type="submit" disabled={updateOwner.isPending} className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                {updateOwner.isPending ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODALE : REINITIALISER MOT DE PASSE ==================== */}
      {pwdTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              resetPwd.mutate();
            }}
            className="bg-white rounded-3xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-extrabold text-[#0a2558]">Réinitialiser le mot de passe</h2>
              <button type="button" onClick={() => setPwdTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer">
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Propriétaire : <strong>{pwdTarget.firstName} {pwdTarget.lastName}</strong> ({pwdTarget.email}). Ses sessions actives seront immédiatement déconnectées.
            </p>
            <input required type="password" minLength={10} placeholder="Nouveau mot de passe (10 caractères min.) *" value={resetNewPwd} onChange={(e) => setResetNewPwd(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
            <input placeholder="Motif (optionnel)" value={resetReason} onChange={(e) => setResetReason(e.target.value)} className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs" />
            <div className="flex gap-2">
              <button type="button" onClick={() => setPwdTarget(null)} className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer">
                Annuler
              </button>
              <button type="submit" disabled={resetNewPwd.length < 10 || resetPwd.isPending} className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50">
                {resetPwd.isPending ? 'Mise à jour...' : 'Confirmer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
