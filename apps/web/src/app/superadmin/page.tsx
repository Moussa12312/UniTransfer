'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Database,
  Edit3,
  Globe,
  KeyRound,
  LockOpen,
  LogOut,
  MessageCircle,
  MonitorSmartphone,
  Plus,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch } from '@/lib/api';

type TabKey = 'overview' | 'accounts' | 'sessions' | 'integrations' | 'security';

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
    openDisputesCount: number;
    activeSessionsCount: number;
    securityEvents24h: number;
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

interface ManagedAccount {
  id: string;
  operatorCode: string | null;
  email: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  role: 'SUPER_ADMIN' | 'OWNER' | 'OPERATOR';
  status: 'ACTIVE' | 'SUSPENDED' | 'BLOCKED' | 'INACTIVE';
  mfaEnabled: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
  liquidityBlocked: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  countryId: string | null;
  agencyId: string | null;
  country?: { id: string; code: string; name: string } | null;
  agency?: { id: string; code: string; name: string; city: string } | null;
  activeSessionsCount: number;
  _count?: { originTransfers: number; payouts: number };
}

interface ActiveSessionRow {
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

interface GeoOptions {
  countries: Array<{ id: string; code: string; name: string; isActive: boolean }>;
  agencies: Array<{
    id: string;
    code: string;
    name: string;
    city: string;
    countryId: string;
    isActive: boolean;
  }>;
}

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m ${sec % 60}s`;
}

const ROLE_BADGE: Record<string, { label: string; cls: string }> = {
  SUPER_ADMIN: { label: 'Super Admin', cls: 'bg-violet-100 text-violet-800 border-violet-200' },
  OWNER: { label: 'Propriétaire', cls: 'bg-blue-100 text-blue-800 border-blue-200' },
  OPERATOR: { label: 'Opérateur', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const STATUS_BADGE: Record<string, { label: string; cls: string }> = {
  ACTIVE: { label: 'Actif', cls: 'bg-emerald-100 text-emerald-800' },
  SUSPENDED: { label: 'Suspendu', cls: 'bg-amber-100 text-amber-800' },
  BLOCKED: { label: 'Bloqué', cls: 'bg-red-100 text-red-700' },
  INACTIVE: { label: 'Inactif', cls: 'bg-slate-200 text-slate-700' },
};

export default function SuperAdminPage() {
  const qc = useQueryClient();
  const { user, refreshUser } = useAuth();

  const [activeTab, setActiveTab] = useState<TabKey>('accounts');
  const [banner, setBanner] = useState<string | null>(null);

  // Filtres comptes
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Modale creation Proprietaire
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Modale edition complete d'un compte
  const [editingUser, setEditingUser] = useState<ManagedAccount | null>(null);
  const [editFirstName, setEditFirstName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editRole, setEditRole] = useState<'OWNER' | 'OPERATOR'>('OWNER');
  const [editStatus, setEditStatus] = useState<ManagedAccount['status']>('ACTIVE');
  const [editCountryId, setEditCountryId] = useState('');
  const [editAgencyId, setEditAgencyId] = useState('');
  const [editResetMfa, setEditResetMfa] = useState(false);
  const [editReason, setEditReason] = useState('');

  // Modale reset mot de passe
  const [pwdTarget, setPwdTarget] = useState<ManagedAccount | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetReason, setResetReason] = useState('');

  // Audit search
  const [auditSearch, setAuditSearch] = useState('');

  // MFA TOTP Super Admin
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; qrDataUrl: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaDisablePwd, setMfaDisablePwd] = useState('');

  // WhatsApp test
  const [waTestPhone, setWaTestPhone] = useState('');

  const { data: overview, refetch: refetchOverview } = useQuery({
    queryKey: ['superadmin-overview'],
    queryFn: () => apiFetch<OverviewResponse>('/superadmin/overview'),
  });

  const { data: accounts = [], isLoading: loadingAccounts } = useQuery({
    queryKey: ['superadmin-users', roleFilter, statusFilter, searchQuery],
    queryFn: () => {
      const params = new URLSearchParams();
      if (roleFilter) params.set('role', roleFilter);
      if (statusFilter) params.set('status', statusFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const qs = params.toString();
      return apiFetch<ManagedAccount[]>(`/superadmin/users${qs ? `?${qs}` : ''}`);
    },
  });

  const { data: geo } = useQuery({
    queryKey: ['superadmin-geo-options'],
    queryFn: () => apiFetch<GeoOptions>('/superadmin/geo-options'),
  });

  const { data: sessions = [], isLoading: loadingSessions } = useQuery({
    queryKey: ['superadmin-sessions'],
    queryFn: () => apiFetch<ActiveSessionRow[]>('/superadmin/sessions?limit=80'),
    enabled: activeTab === 'sessions',
  });

  const { data: auditLogs = [] } = useQuery({
    queryKey: ['superadmin-audit-logs', auditSearch],
    queryFn: () =>
      apiFetch<OverviewResponse['recentAudits']>(
        `/superadmin/audit-logs?limit=60${auditSearch.trim() ? `&search=${encodeURIComponent(auditSearch.trim())}` : ''}`,
      ),
    enabled: activeTab === 'security',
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
          templateCode: string | null;
          payloadSummary: string;
          status: string;
          providerRef: string | null;
          errorMessage: string | null;
          createdAt: string;
        }>;
      }>('/notifications/whatsapp/status'),
  });

  const filteredAgencies = useMemo(
    () => (geo?.agencies ?? []).filter((a) => !editCountryId || a.countryId === editCountryId),
    [geo, editCountryId],
  );

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['superadmin-overview'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-users'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-sessions'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-audit-logs'] });
    void qc.invalidateQueries({ queryKey: ['superadmin-whatsapp-status'] });
  };

  const openEditModal = (acc: ManagedAccount) => {
    setEditingUser(acc);
    setEditFirstName(acc.firstName);
    setEditLastName(acc.lastName);
    setEditEmail(acc.email);
    setEditPhone(acc.phone ?? '');
    setEditRole(acc.role === 'OPERATOR' ? 'OPERATOR' : 'OWNER');
    setEditStatus(acc.status);
    setEditCountryId(acc.countryId ?? '');
    setEditAgencyId(acc.agencyId ?? '');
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

  const updateUser = useMutation({
    mutationFn: () => {
      if (!editingUser) throw new Error('Aucun compte sélectionné');
      const isSelfOrSuperAdmin = editingUser.role === 'SUPER_ADMIN';
      return apiFetch(`/superadmin/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          firstName: editFirstName,
          lastName: editLastName,
          email: editEmail,
          phone: editPhone.trim() || null,
          ...(!isSelfOrSuperAdmin
            ? {
                role: editRole,
                status: editStatus,
                countryId: editRole === 'OPERATOR' ? editCountryId || null : null,
                agencyId: editRole === 'OPERATOR' ? editAgencyId || null : null,
              }
            : {}),
          resetMfa: editResetMfa,
          reason: editReason.trim() || undefined,
        }),
      });
    },
    onSuccess: async () => {
      const wasSelf = editingUser?.id === user?.id;
      setEditingUser(null);
      setBanner('Modifications du compte enregistrées et auditées.');
      refreshAll();
      if (wasSelf) await refreshUser();
    },
  });

  const quickStatus = useMutation({
    mutationFn: (p: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      apiFetch(`/superadmin/users/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: p.status,
          reason:
            p.status === 'SUSPENDED'
              ? 'Suspension rapide par le Super Admin'
              : 'Réactivation par le Super Admin',
        }),
      }),
    onSuccess: () => {
      setBanner('Statut du compte mis à jour.');
      refreshAll();
    },
  });

  const unlockAccount = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/superadmin/users/${id}/unlock`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Déverrouillage par le Super Admin' }),
      }),
    onSuccess: () => {
      setBanner('Compte déverrouillé et compteur réinitialisé.');
      refreshAll();
    },
  });

  const resetPwd = useMutation({
    mutationFn: () => {
      if (!pwdTarget) throw new Error('Aucun compte sélectionné');
      return apiFetch(`/superadmin/users/${pwdTarget.id}/reset-password`, {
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
      setBanner('Mot de passe réinitialisé et sessions actives révoquées.');
      refreshAll();
    },
  });

  const revokeUserSessions = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ revokedCount: number }>(`/superadmin/users/${id}/revoke-sessions`, {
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
      setBanner('Maintenance des expirations et purge exécutées.');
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
          ? `Message WhatsApp de test envoyé (${res.providerRef ?? 'OK'}).`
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
        body: JSON.stringify({ password: mfaDisablePwd }),
      }),
    onSuccess: async () => {
      setMfaDisablePwd('');
      setBanner('MFA TOTP désactivée.');
      await refreshUser();
    },
  });

  const kpis = overview?.kpis;
  const sys = overview?.system;
  const anyError =
    createOwner.error ||
    updateUser.error ||
    quickStatus.error ||
    unlockAccount.error ||
    resetPwd.error ||
    revokeUserSessions.error ||
    revokeSingleSession.error ||
    runExpiry.error ||
    testWhatsApp.error ||
    setupMfa.error ||
    enableMfa.error ||
    disableMfa.error;

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode; badge?: number }> = [
    { key: 'accounts', label: 'Comptes & Accès', icon: <Users className="h-4 w-4" />, badge: (kpis?.ownersTotal ?? 0) + (kpis?.operatorsTotal ?? 0) },
    { key: 'overview', label: 'Infrastructure', icon: <Server className="h-4 w-4" /> },
    { key: 'sessions', label: 'Sessions actives', icon: <MonitorSmartphone className="h-4 w-4" />, badge: kpis?.activeSessionsCount },
    { key: 'integrations', label: 'WhatsApp & API', icon: <MessageCircle className="h-4 w-4" /> },
    { key: 'security', label: 'Sécurité & Audit', icon: <ShieldCheck className="h-4 w-4" />, badge: kpis?.securityEvents24h || undefined },
  ];

  return (
    <AppShell requiredRole="SUPER_ADMIN">
      <div className="space-y-5">
        {/* Bandeau Console Developpeur Enterprise */}
        <section className="rounded-3xl bg-gradient-to-br from-[#090d1f] via-[#131d47] to-[#0a2558] text-white p-5 sm:p-6 shadow-lg border border-indigo-900/50">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/40 text-violet-100 text-[11px] font-bold">
                  <Cpu className="h-3.5 w-3.5" />
                  Control Plane • Super Admin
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
                Connecté en tant que <strong className="text-white">{user?.firstName} {user?.lastName}</strong> ({user?.email}) — Gouvernance complète des comptes, sessions, sécurité et intégrations.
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

          {/* 6 KPI compacts */}
          {kpis && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 mt-5">
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Propriétaires</div>
                <div className="text-lg font-extrabold">{kpis.ownersActive} <span className="text-xs font-normal text-slate-400">/ {kpis.ownersTotal}</span></div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Opérateurs</div>
                <div className="text-lg font-extrabold">{kpis.operatorsActive} <span className="text-xs font-normal text-slate-400">/ {kpis.operatorsTotal}</span></div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Réseau (Pays/Ag.)</div>
                <div className="text-lg font-extrabold">{kpis.countriesTotal} / {kpis.agenciesTotal}</div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Transferts</div>
                <div className="text-lg font-extrabold">
                  {kpis.transfersTotal}{' '}
                  <span className="text-[11px] font-semibold text-emerald-300">+{kpis.transfersToday}</span>
                </div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Sessions actives</div>
                <div className="text-lg font-extrabold">{kpis.activeSessionsCount}</div>
              </div>
              <div className="rounded-2xl bg-white/8 border border-white/10 px-3.5 py-2.5">
                <div className="text-[11px] text-slate-300">Litiges ouverts</div>
                <div className={`text-lg font-extrabold ${kpis.openDisputesCount > 0 ? 'text-amber-300' : ''}`}>
                  {kpis.openDisputesCount}
                </div>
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
                onClick={() => setActiveTab(t.key)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition cursor-pointer ${
                  active
                    ? 'bg-[#0a2558] text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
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

        {/* Alertes succes / erreur */}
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

        {/* ==================== ONGLET 1 : COMPTES & ACCES ==================== */}
        {activeTab === 'accounts' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {/* Barre de filtres */}
            <div className="p-4 border-b border-slate-100 flex flex-col md:flex-row md:items-center gap-3 justify-between bg-slate-50/70">
              <div className="relative flex-1 max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Rechercher par nom, e-mail, téléphone ou code..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#1d64f2]"
                />
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="">Tous les rôles</option>
                  <option value="OWNER">Propriétaires</option>
                  <option value="OPERATOR">Opérateurs</option>
                  <option value="SUPER_ADMIN">Super Admin</option>
                </select>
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
            </div>

            {loadingAccounts ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Chargement des comptes de la plateforme...
              </div>
            ) : accounts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Aucun compte ne correspond à ces critères.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {accounts.map((acc) => {
                  const roleInfo = ROLE_BADGE[acc.role] ?? ROLE_BADGE.OPERATOR;
                  const statusInfo = STATUS_BADGE[acc.status] ?? STATUS_BADGE.ACTIVE;
                  const isLocked = Boolean(
                    acc.lockedUntil && new Date(acc.lockedUntil) > new Date(),
                  );
                  const isSelf = acc.id === user?.id;

                  return (
                    <div
                      key={acc.id}
                      className="p-4 sm:px-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 hover:bg-slate-50/70 transition"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 text-sm">
                            {acc.firstName} {acc.lastName}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${roleInfo.cls}`}
                          >
                            {roleInfo.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${statusInfo.cls}`}
                          >
                            {statusInfo.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              acc.mfaEnabled
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            {acc.mfaEnabled ? 'MFA Active' : 'Sans MFA'}
                          </span>
                          {isLocked && (
                            <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                              Verrouillé ({acc.failedLoginAttempts} échecs)
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 break-all">
                          {acc.email}
                          {acc.phone ? ` • ${acc.phone}` : ''}
                          {acc.operatorCode ? ` • ${acc.operatorCode}` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 flex items-center gap-3 flex-wrap">
                          {acc.country && (
                            <span>
                              {acc.country.name}
                              {acc.agency ? ` / ${acc.agency.name}` : ''}
                            </span>
                          )}
                          <span>
                            Sessions : <strong className="text-slate-600">{acc.activeSessionsCount}</strong>
                          </span>
                          <span>
                            Dernière connexion :{' '}
                            {acc.lastLoginAt
                              ? new Date(acc.lastLoginAt).toLocaleString('fr-FR')
                              : 'Jamais'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditModal(acc)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#0a2558] text-white text-xs font-bold hover:bg-[#14377a] cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Modifier
                        </button>

                        {!isSelf && acc.role !== 'SUPER_ADMIN' && (
                          <button
                            type="button"
                            onClick={() =>
                              quickStatus.mutate({
                                id: acc.id,
                                status: acc.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                              })
                            }
                            className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                              acc.status === 'ACTIVE'
                                ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                                : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                            }`}
                          >
                            {acc.status === 'ACTIVE' ? 'Suspendre' : 'Activer'}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setPwdTarget(acc);
                            setResetNewPwd('');
                            setResetReason('');
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200 text-xs font-bold cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          MDP
                        </button>

                        {(isLocked || acc.failedLoginAttempts > 0) && (
                          <button
                            type="button"
                            onClick={() => unlockAccount.mutate(acc.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-50 text-[#1d64f2] border border-blue-200 text-xs font-bold cursor-pointer"
                          >
                            <LockOpen className="h-3.5 w-3.5" />
                            Déverrouiller
                          </button>
                        )}

                        {!isSelf && acc.activeSessionsCount > 0 && (
                          <button
                            type="button"
                            onClick={() => revokeUserSessions.mutate(acc.id)}
                            title="Révoquer toutes les sessions de ce compte"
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

        {/* ==================== ONGLET 2 : INFRASTRUCTURE ==================== */}
        {activeTab === 'overview' && sys && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
                  <dt>Corridors actifs</dt>
                  <dd className="font-bold text-slate-900">{kpis?.corridorsActive ?? 0}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Transferts payés</dt>
                  <dd className="font-bold text-emerald-700">{kpis?.transfersPaid ?? 0}</dd>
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
                  Canaux & Notifications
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
                    {sys.whatsappConfigured ? `Actif (${sys.whatsappMode})` : 'En attente clés .env'}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt>Événements sécurité (24h)</dt>
                  <dd className="font-bold text-slate-900">{kpis?.securityEvents24h ?? 0}</dd>
                </div>
              </dl>
            </div>
          </div>
        )}

        {/* ==================== ONGLET 3 : SESSIONS ACTIVES ==================== */}
        {activeTab === 'sessions' && (
          <section className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="font-bold text-sm text-[#0a2558]">
                Sessions actives sur la plateforme ({sessions.length})
              </div>
              <button
                type="button"
                onClick={refreshAll}
                className="text-xs font-bold text-[#1d64f2] hover:underline cursor-pointer"
              >
                Rafraîchir
              </button>
            </div>
            {loadingSessions ? (
              <div className="p-8 text-center text-sm text-slate-500">Chargement des sessions...</div>
            ) : sessions.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">Aucune session active.</div>
            ) : (
              <div className="divide-y divide-slate-100">
                {sessions.map((s) => {
                  const roleInfo = ROLE_BADGE[s.user.role] ?? ROLE_BADGE.OPERATOR;
                  return (
                    <div
                      key={s.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <strong className="text-slate-900">
                            {s.user.firstName} {s.user.lastName}
                          </strong>
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${roleInfo.cls}`}>
                            {roleInfo.label}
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
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ==================== ONGLET 4 : WHATSAPP & INTEGRATIONS ==================== */}
        {activeTab === 'integrations' && (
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
                <div className="text-lg font-extrabold text-emerald-800">{waStatus?.counts.sent ?? 0}</div>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-100 text-xs">
                <div className="text-amber-700">Ignorés (SKIPPED)</div>
                <div className="text-lg font-extrabold text-amber-800">{waStatus?.counts.skipped ?? 0}</div>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-100 text-xs">
                <div className="text-rose-700">Échecs (FAILED)</div>
                <div className="text-lg font-extrabold text-rose-800">{waStatus?.counts.failed ?? 0}</div>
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

            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700">
                Journal des 15 derniers envois WhatsApp
              </div>
              {(waStatus?.recentLogs ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">Aucun envoi WhatsApp enregistré pour le moment.</p>
              ) : (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                  {(waStatus?.recentLogs ?? []).map((log) => (
                    <div key={log.id} className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-mono font-bold text-slate-800">{log.recipient}</span>
                          <span className="text-slate-500">{log.templateCode ?? 'MESSAGE'}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              log.status === 'SENT'
                                ? 'bg-emerald-100 text-emerald-800'
                                : log.status === 'FAILED'
                                  ? 'bg-red-100 text-red-700'
                                  : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {log.status}
                          </span>
                        </div>
                        {log.errorMessage && (
                          <div className="text-[11px] text-rose-700">{log.errorMessage}</div>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        {new Date(log.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {/* ==================== ONGLET 5 : SECURITE & AUDIT ==================== */}
        {activeTab === 'security' && (
          <div className="space-y-5">
            {/* MFA TOTP */}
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

            {/* Journaux */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-bold text-sm text-[#0a2558]">
                    <Activity className="h-4 w-4 text-[#1d64f2]" />
                    Journal d&apos;audit global
                  </div>
                  <input
                    type="search"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filtrer action..."
                    className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs w-40"
                  />
                </div>
                <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                  {auditLogs.map((a) => (
                    <div key={a.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-[#0a2558]">{a.action}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(a.createdAt).toLocaleString('fr-FR')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {a.actor ? `${a.actor.firstName} ${a.actor.lastName} (${a.actor.role})` : 'Système'} • {a.entityType}
                      </div>
                      {a.reason && <div className="text-[11px] text-slate-600 italic">{a.reason}</div>}
                    </div>
                  ))}
                </div>
              </section>

              <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
                <div className="flex items-center gap-2 font-bold text-sm text-[#0a2558]">
                  <ShieldAlert className="h-4 w-4 text-rose-600" />
                  Événements de sécurité récents
                </div>
                <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
                  {(overview?.recentSecurityEvents ?? []).map((ev) => (
                    <div key={ev.id} className="py-2.5 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-rose-700">{ev.eventType}</span>
                        <span className="text-[10px] text-slate-400">
                          {new Date(ev.createdAt).toLocaleString('fr-FR')}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">IP : {ev.ipAddress ?? '—'}</div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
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
              <h2 className="text-base font-extrabold text-[#0a2558]">
                Créer un nouveau Propriétaire
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <input
                required
                placeholder="Prénom *"
                value={newFirstName}
                onChange={(e) => setNewFirstName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
              <input
                required
                placeholder="Nom *"
                value={newLastName}
                onChange={(e) => setNewLastName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
              />
            </div>
            <input
              required
              type="email"
              placeholder="Adresse e-mail *"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <input
              required
              placeholder="Téléphone (+indicatif) *"
              value={newPhone}
              onChange={(e) => setNewPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <input
              required
              type="password"
              minLength={10}
              placeholder="Mot de passe initial (10 caractères min.) *"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={createOwner.isPending}
                className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {createOwner.isPending ? 'Création...' : 'Créer le compte'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODALE : MODIFIER UN COMPTE ==================== */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateUser.mutate();
            }}
            className="bg-white rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl border border-slate-200 my-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[#0a2558]">
                  Modifier le compte
                </h2>
                <p className="text-[11px] text-slate-500 font-mono">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Prénom *</label>
                <input
                  required
                  value={editFirstName}
                  onChange={(e) => setEditFirstName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Nom *</label>
                <input
                  required
                  value={editLastName}
                  onChange={(e) => setEditLastName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Adresse e-mail *</label>
                <input
                  required
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Téléphone</label>
                <input
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="+223..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>
            </div>

            {editingUser.role !== 'SUPER_ADMIN' && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Rôle</label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as 'OWNER' | 'OPERATOR')}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      <option value="OWNER">Propriétaire (OWNER)</option>
                      <option value="OPERATOR">Opérateur (OPERATOR)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">Statut du compte</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value as ManagedAccount['status'])}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white"
                    >
                      <option value="ACTIVE">Actif</option>
                      <option value="SUSPENDED">Suspendu</option>
                      <option value="BLOCKED">Bloqué</option>
                      <option value="INACTIVE">Inactif</option>
                    </select>
                  </div>
                </div>

                {editRole === 'OPERATOR' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Pays</label>
                      <select
                        value={editCountryId}
                        onChange={(e) => {
                          setEditCountryId(e.target.value);
                          setEditAgencyId('');
                        }}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      >
                        <option value="">Sélectionner un pays...</option>
                        {(geo?.countries ?? []).map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">Agence</label>
                      <select
                        value={editAgencyId}
                        onChange={(e) => setEditAgencyId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                      >
                        <option value="">Sélectionner une agence...</option>
                        {filteredAgencies.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.name} ({a.city})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </>
            )}

            {editingUser.mfaEnabled && (
              <label className="flex items-center gap-2 p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editResetMfa}
                  onChange={(e) => setEditResetMfa(e.target.checked)}
                />
                Réinitialiser / désactiver la MFA TOTP (secours perte de téléphone)
              </label>
            )}

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                Motif de modification (journal d&apos;audit)
              </label>
              <input
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="ex: Correction e-mail / changement d'agence"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={updateUser.isPending}
                className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {updateUser.isPending ? 'Enregistrement...' : 'Enregistrer les modifications'}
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
              <h2 className="text-base font-extrabold text-[#0a2558]">
                Réinitialiser le mot de passe
              </h2>
              <button
                type="button"
                onClick={() => setPwdTarget(null)}
                className="p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Compte : <strong>{pwdTarget.firstName} {pwdTarget.lastName}</strong> ({pwdTarget.email}). Toutes ses sessions actives seront immédiatement déconnectées.
            </p>
            <input
              required
              type="password"
              minLength={10}
              placeholder="Nouveau mot de passe (10 caractères min.) *"
              value={resetNewPwd}
              onChange={(e) => setResetNewPwd(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <input
              placeholder="Motif (optionnel)"
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setPwdTarget(null)}
                className="flex-1 py-2.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={resetNewPwd.length < 10 || resetPwd.isPending}
                className="flex-1 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {resetPwd.isPending ? 'Mise à jour...' : 'Confirmer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </AppShell>
  );
}
