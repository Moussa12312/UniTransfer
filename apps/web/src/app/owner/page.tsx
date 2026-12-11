'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  ArrowLeftRight,
  Bell,
  ChevronRight,
  FileBarChart2,
  LayoutDashboard,
  Percent,
  Settings,
  Users,
} from 'lucide-react';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { apiFetch } from '@/lib/api';

interface OwnerSummary {
  kpis: {
    totalTransfers: number;
    todayTransfers: number;
    pendingTransfers: number;
    paidTransfers: number;
    blockedOrReviewTransfers: number;
    activeOperatorsCount: number;
    openDisputesCount: number;
    lowBalanceAlertsCount: number;
    unreadNotificationsCount: number;
  };
  liquidityByCurrency: Array<{
    currencyCode: string;
    symbol: string;
    decimals: number;
    totalAvailableMinor: string;
    totalReservedMinor: string;
  }>;
}

export default function OwnerHomePage() {
  const { user } = useAuth();
  const [countryId, setCountryId] = useState('');

  const { data: countries = [] } = useQuery({
    queryKey: ['owner-countries-filter'],
    queryFn: () =>
      apiFetch<Array<{ id: string; code: string; name: string }>>('/config/countries'),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['owner-summary', countryId],
    queryFn: () =>
      apiFetch<OwnerSummary>(
        `/dashboard/owner-summary${countryId ? `?countryId=${countryId}` : ''}`,
      ),
    refetchInterval: 25_000,
  });

  const kpis = data?.kpis;

  // Les 8 rubriques principales v2.0 (sans barre laterale, grille 4x2 sur PC, 2 colonnes sur mobile)
  const OWNER_CARDS = [
    {
      href: '/owner/dashboard',
      title: 'Tableau de bord',
      subtitle: 'Indicateurs et liquidités',
      icon: LayoutDashboard,
      accent: 'from-[#0a2558] to-[#1d64f2]',
      badge: kpis ? `${kpis.todayTransfers} auj.` : undefined,
    },
    {
      href: '/owner/transfers',
      title: 'Tous les transferts',
      subtitle: 'Suivi global et contrôles',
      icon: ArrowLeftRight,
      accent: 'from-[#1a73f8] to-[#0f52d6]',
      badge: kpis && kpis.pendingTransfers > 0 ? `${kpis.pendingTransfers} en attente` : undefined,
    },
    {
      href: '/owner/operators',
      title: 'Gestion des opérateurs',
      subtitle: 'Comptes, agences et caisses',
      icon: Users,
      accent: 'from-[#16a34a] to-[#0d7c36]',
      badge: kpis ? `${kpis.activeOperatorsCount} actifs` : undefined,
    },
    {
      href: '/owner/activities',
      title: 'Activités des opérateurs',
      subtitle: 'Opérations et anomalies',
      icon: Activity,
      accent: 'from-[#0fb5c9] to-[#0888a6]',
    },
    {
      href: '/owner/commissions',
      title: 'Bénéfices et commissions',
      subtitle: 'Taux, frais et revenus',
      icon: Percent,
      accent: 'from-[#7c5dfa] to-[#5633d6]',
    },
    {
      href: '/owner/notifications',
      title: 'Notifications',
      subtitle: 'Alertes et litiges liquidités',
      icon: Bell,
      accent: 'from-[#ff9f1a] to-[#e66c00]',
      badge:
        kpis && (kpis.unreadNotificationsCount > 0 || kpis.openDisputesCount > 0)
          ? `${kpis.unreadNotificationsCount} non lues${kpis.openDisputesCount > 0 ? ` • ${kpis.openDisputesCount} litige(s)` : ''}`
          : undefined,
    },
    {
      href: '/owner/reports',
      title: 'Rapports et historique',
      subtitle: 'Exports CSV et journal d’audit',
      icon: FileBarChart2,
      accent: 'from-[#334155] to-[#0f172a]',
    },
    {
      href: '/owner/settings',
      title: 'Paramètres',
      subtitle: 'Pays, moyens et corridors',
      icon: Settings,
      accent: 'from-[#1e3a8a] to-[#1e40af]',
    },
  ];

  return (
    <AppShell requiredRole="OWNER">
      {/* Banniere Proprietaire + Filtre Pays */}
      <section className="rounded-3xl bg-gradient-to-r from-[#dfecff] via-[#eef5ff] to-[#d6e7ff] border border-blue-200/70 p-5 sm:p-6 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0a2558]">
            Bonjour {user?.firstName} !
          </h1>
          <p className="text-sm text-slate-700 mt-0.5">
            Supervision globale UniTransfer — données calculées en temps réel.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <label htmlFor="owner-country-filter" className="text-xs font-bold text-[#0a2558] shrink-0">
            Périmètre :
          </label>
          <select
            id="owner-country-filter"
            value={countryId}
            onChange={(e) => setCountryId(e.target.value)}
            className="flex-1 sm:flex-none rounded-xl bg-white border border-blue-200 px-3 py-2 text-xs font-semibold text-[#0a2558] shadow-xs min-w-0"
          >
            <option value="">Tous les pays</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Resume KPI synthetique */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Transferts (Total / Auj.)</div>
          <div className="text-2xl font-extrabold text-[#0a2558] mt-1">
            {isLoading ? '—' : `${kpis?.totalTransfers ?? 0} / ${kpis?.todayTransfers ?? 0}`}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Payés / En attente</div>
          <div className="text-2xl font-extrabold text-emerald-700 mt-1">
            {isLoading ? '—' : `${kpis?.paidTransfers ?? 0} / ${kpis?.pendingTransfers ?? 0}`}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Alertes caisses & Litiges</div>
          <div className="text-2xl font-extrabold text-amber-600 mt-1">
            {isLoading
              ? '—'
              : `${kpis?.lowBalanceAlertsCount ?? 0} / ${kpis?.openDisputesCount ?? 0}`}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs">
          <div className="text-xs font-semibold text-slate-500">Liquidités disponibles</div>
          <div className="mt-1 space-y-0.5">
            {isLoading ? (
              <span className="text-sm text-slate-400">Calcul...</span>
            ) : (data?.liquidityByCurrency.length ?? 0) === 0 ? (
              <span className="text-sm text-slate-500">0</span>
            ) : (
              data?.liquidityByCurrency.map((liq) => (
                <div key={liq.currencyCode} className="text-sm font-extrabold text-[#0a2558]">
                  {formatMoneyDisplay(
                    liq.totalAvailableMinor,
                    liq.decimals,
                    liq.symbol,
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </section>

      {/* Grille des 8 grandes cartes d'actions (Section 11 v2.0) */}
      <section aria-label="Rubriques principales propriétaire">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {OWNER_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className={`group rounded-2xl bg-gradient-to-br ${card.accent} text-white p-3.5 sm:p-5 shadow-md hover:shadow-xl hover:-translate-y-0.5 transition-all flex flex-col justify-between min-h-[136px] sm:min-h-[172px] min-w-0`}
              >
                <div className="flex items-start justify-between gap-1.5 min-w-0">
                  <span className="h-10 w-10 sm:h-11 sm:w-11 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5 sm:h-6 sm:w-6 text-white" />
                  </span>
                  {card.badge && (
                    <span className="px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-full bg-white/20 text-[10px] sm:text-[11px] font-bold leading-tight text-right max-w-[96px] sm:max-w-none truncate">
                      {card.badge}
                    </span>
                  )}
                </div>

                <div className="mt-3 sm:mt-4 flex items-end justify-between gap-1.5 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[13px] sm:text-base font-bold leading-snug break-words">
                      {card.title}
                    </div>
                    <div className="text-xs text-white/80 mt-0.5 hidden sm:block">
                      {card.subtitle}
                    </div>
                  </div>
                  <span className="h-6 w-6 sm:h-7 sm:w-7 rounded-full bg-white text-slate-800 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                    <ChevronRight className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      </section>
    </AppShell>
  );
}
