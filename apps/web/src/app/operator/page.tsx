'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Banknote,
  Bell,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  History,
  Info,
  Landmark,
  Send,
  Smartphone,
  Wallet,
} from 'lucide-react';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { apiFetch } from '@/lib/api';

interface OperatorSummary {
  cashbox: {
    accounts: Array<{
      id: string;
      currencyCode: string;
      calculatedBalanceMinor: string;
      reservedBalanceMinor: string;
      availableBalanceMinor: string;
      isLowBalance: boolean;
      currency: { code: string; symbol: string; decimals: number };
      paymentMethod: { id: string; name: string; category: string };
    }>;
  };
  notifications: {
    items: Array<{
      id: string;
      title: string;
      message: string;
      severity: 'INFO' | 'WARNING' | 'SUCCESS' | 'CRITICAL';
      targetUrl?: string | null;
      readAt?: string | null;
      createdAt: string;
    }>;
    unreadCount: number;
  };
  pendingPayouts: Array<{
    id: string;
    reference: string;
    status: string;
    beneficiary: { firstName: string; lastName: string };
    financialSnapshot?: {
      netPayoutDestMinor: string;
      destinationCurrencyCode: string;
      destinationDecimals: number;
    } | null;
  }>;
  pendingLiquidity: Array<{
    id: string;
    reference: string;
    status: string;
    requestedAmountMinor: string;
    currencyCode: string;
    paymentMethod: { name: string };
  }>;
}

const ACTION_CARDS = [
  {
    href: '/operator/transfers/new',
    title: 'Nouveau transfert',
    subtitle: "Envoyer de l'argent vers un autre pays",
    icon: Send,
    gradient: 'from-[#1a73f8] to-[#0f52d6]',
  },
  {
    href: '/operator/payouts',
    title: 'Retrait / Paiement',
    subtitle: 'Payer un bénéficiaire',
    icon: Banknote,
    gradient: 'from-[#22c55e] to-[#129b47]',
  },
  {
    href: '/operator/tickets',
    title: 'Valider un ticket',
    subtitle: 'Confirmer une présentation',
    icon: ClipboardCheck,
    gradient: 'from-[#ff9f1a] to-[#eb6f05]',
  },
  {
    href: '/operator/deposits',
    title: 'Dépôts',
    subtitle: 'Ajouter des fonds dans votre caisse',
    icon: Landmark,
    gradient: 'from-[#7c5dfa] to-[#5633d6]',
  },
  {
    href: '/operator/history',
    title: 'Historique',
    subtitle: 'Voir vos opérations et reçus',
    icon: History,
    gradient: 'from-[#0fb5c9] to-[#0888a6]',
  },
];

function CategoryIcon({ category }: { category: string }) {
  if (category === 'CASH') return <Banknote className="h-5 w-5 text-emerald-600" />;
  if (category === 'MOBILE_MONEY') return <Smartphone className="h-5 w-5 text-orange-500" />;
  return <Landmark className="h-5 w-5 text-blue-600" />;
}

export default function OperatorHomePage() {
  const { user } = useAuth();

  const { data, isLoading, error } = useQuery({
    queryKey: ['operator-home-summary'],
    queryFn: () => apiFetch<OperatorSummary>('/dashboard/operator-summary'),
    refetchInterval: 20_000,
  });

  const accounts = data?.cashbox.accounts ?? [];
  // Agregation informative uniquement par devise principale (Section 9.1)
  const primaryCurrency = accounts[0]?.currency;
  const primaryAccounts = primaryCurrency
    ? accounts.filter((a) => a.currencyCode === primaryCurrency.code)
    : [];
  const totalAvailablePrimary = primaryAccounts.reduce(
    (sum, a) => sum + BigInt(a.availableBalanceMinor),
    0n,
  );
  const totalReservedPrimary = primaryAccounts.reduce(
    (sum, a) => sum + BigInt(a.reservedBalanceMinor),
    0n,
  );

  return (
    <AppShell requiredRole="OPERATOR">
      {/* Banniere d'accueil fidele a Maquette_de_reference.jpeg */}
      <section className="rounded-3xl bg-gradient-to-r from-[#dfecff] via-[#eef5ff] to-[#d6e7ff] border border-blue-200/70 p-5 sm:p-7 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 sm:h-16 sm:w-16 rounded-2xl bg-gradient-to-br from-[#0a2558] to-[#1d64f2] text-white font-bold text-xl flex items-center justify-center shadow-md shrink-0">
            {user?.firstName?.[0]}
            {user?.lastName?.[0]}
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0a2558] tracking-tight">
              Bonjour {user?.firstName} !
            </h1>
            <p className="text-sm sm:text-base text-slate-700 mt-0.5">
              Que souhaitez-vous faire aujourd&apos;hui ?
            </p>
            {user?.country && (
              <p className="sm:hidden text-xs font-semibold text-[#0a2558]/80 mt-1">
                {user.country.code} • {user.country.name}
                {user.agency ? ` — ${user.agency.name}` : ''}
              </p>
            )}
          </div>
        </div>
        <div className="hidden md:block text-right">
          <p className="text-base font-bold italic text-[#0a2558]">
            Plus proche,
          </p>
          <p className="text-base font-bold italic text-[#1d64f2]">
            plus rapide, plus simple
          </p>
        </div>
      </section>

      {/* 5 Grandes cartes d'actions colorees (5 colonnes sur PC, bandeaux tactiles sur Mobile) */}
      <section aria-label="Actions rapides" className="mb-6">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3 sm:gap-4">
          {ACTION_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <Link
                key={card.href}
                href={card.href}
                className={`group rounded-2xl bg-gradient-to-br ${card.gradient} text-white p-4 md:p-5 shadow-md hover:shadow-xl hover:-translate-y-0.5 transition-all flex md:flex-col items-center md:justify-between md:text-center gap-4 md:min-h-[188px]`}
              >
                <span className="h-12 w-12 md:h-14 md:w-14 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
                  <Icon className="h-7 w-7 text-white" />
                </span>
                <div className="flex-1 md:flex-none">
                  <div className="text-base md:text-lg font-bold leading-snug">
                    {card.title}
                  </div>
                  <div className="text-xs text-white/85 mt-0.5 leading-snug">
                    {card.subtitle}
                  </div>
                </div>
                <span className="h-8 w-8 rounded-full bg-white text-slate-800 flex items-center justify-center shrink-0 group-hover:scale-110 transition-transform">
                  <ChevronRight className="h-5 w-5" />
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {error && (
        <div className="mb-6 p-4 rounded-2xl bg-red-50 border border-red-200 text-sm text-red-700">
          Impossible de charger les données temps réel de votre caisse.
        </div>
      )}

      {/* Zone inferieure 2 colonnes : Ma caisse + Notifications / En attente */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Widget Ma caisse */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden flex flex-col">
          <div className="bg-[#0a2558] text-white px-5 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5 font-bold">
              <Wallet className="h-5 w-5 text-blue-300" />
              Ma caisse
            </div>
            <Link
              href="/operator/cashbox"
              className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-full transition-colors"
            >
              Voir détails
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="p-5 flex-1">
            {isLoading ? (
              <div className="animate-pulse space-y-4">
                <div className="h-8 w-48 bg-slate-200 rounded" />
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="h-16 bg-slate-100 rounded-xl" />
                  ))}
                </div>
              </div>
            ) : accounts.length === 0 ? (
              <p className="text-sm text-slate-500">
                Aucun compte de liquidité affecté à votre profil. Contactez le propriétaire.
              </p>
            ) : (
              <>
                <div className="mb-4 pb-4 border-b border-slate-100 flex items-end justify-between flex-wrap gap-2">
                  <div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-[#0a2558]">
                      {primaryCurrency
                        ? formatMoneyDisplay(
                            totalAvailablePrimary,
                            primaryCurrency.decimals,
                            primaryCurrency.symbol,
                          )
                        : '—'}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Solde total disponible (indicatif — comptes strictement séparés)
                    </div>
                  </div>
                  {totalReservedPrimary > 0n && primaryCurrency && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800">
                      Réservé :{' '}
                      {formatMoneyDisplay(
                        totalReservedPrimary,
                        primaryCurrency.decimals,
                        primaryCurrency.symbol,
                      )}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {accounts.map((acc) => (
                    <div
                      key={acc.id}
                      className={`p-3 rounded-xl border ${
                        acc.isLowBalance
                          ? 'bg-amber-50 border-amber-300'
                          : 'bg-slate-50 border-slate-200/70'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <CategoryIcon category={acc.paymentMethod.category} />
                        {acc.isLowBalance && (
                          <AlertTriangle
                            className="h-4 w-4 text-amber-600"
                            aria-label="Solde bas"
                          />
                        )}
                      </div>
                      <div className="text-xs font-semibold text-slate-700 truncate">
                        {acc.paymentMethod.name}
                      </div>
                      <div className="text-sm font-extrabold text-[#0a2558] mt-0.5">
                        {formatMoneyDisplay(
                          acc.availableBalanceMinor,
                          acc.currency.decimals,
                          acc.currency.symbol,
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Widget Notifications & Actions en attente */}
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden flex flex-col">
          <div className="bg-[#0a2558] text-white px-5 py-3.5 flex items-center justify-between">
            <div className="flex items-center gap-2.5 font-bold">
              <Bell className="h-5 w-5 text-blue-300" />
              Notifications
              {(data?.notifications.unreadCount ?? 0) > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-500 text-white text-xs font-bold">
                  {data?.notifications.unreadCount}
                </span>
              )}
            </div>
            <Link
              href="/operator/notifications"
              className="inline-flex items-center gap-1.5 text-xs font-semibold bg-white/15 hover:bg-white/25 px-3 py-1.5 rounded-full transition-colors"
            >
              Voir toutes
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          <div className="divide-y divide-slate-100 flex-1">
            {isLoading ? (
              <div className="p-5 animate-pulse space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-12 bg-slate-100 rounded-xl" />
                ))}
              </div>
            ) : (data?.notifications.items.length ?? 0) === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Aucune notification pour le moment.
              </div>
            ) : (
              data?.notifications.items.slice(0, 4).map((n) => (
                <Link
                  key={n.id}
                  href={n.targetUrl || '/operator/notifications'}
                  className="flex items-center gap-3.5 px-5 py-3.5 hover:bg-slate-50 transition-colors"
                >
                  {n.severity === 'WARNING' || n.severity === 'CRITICAL' ? (
                    <AlertTriangle className="h-6 w-6 text-amber-500 shrink-0" />
                  ) : n.severity === 'SUCCESS' ? (
                    <CheckCircle2 className="h-6 w-6 text-emerald-500 shrink-0" />
                  ) : (
                    <Info className="h-6 w-6 text-blue-500 shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {n.title}
                    </div>
                    <div className="text-xs text-slate-600 truncate">
                      {n.message}
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 shrink-0" />
                </Link>
              ))
            )}
          </div>

          {/* Resume rapide des operations en attente d'action (Section 12.1) */}
          {((data?.pendingPayouts.length ?? 0) > 0 ||
            (data?.pendingLiquidity.length ?? 0) > 0) && (
            <div className="bg-blue-50/70 border-t border-blue-100 px-5 py-3 flex items-center justify-between gap-2 flex-wrap text-xs">
              <span className="font-semibold text-[#0a2558]">
                En attente : {data?.pendingPayouts.length ?? 0} retrait(s) disponible(s) •{' '}
                {data?.pendingLiquidity.length ?? 0} demande(s) de liquidités
              </span>
              <Link
                href="/operator/payouts"
                className="font-bold text-[#1d64f2] hover:underline"
              >
                Traiter →
              </Link>
            </div>
          )}
        </div>
      </section>
    </AppShell>
  );
}
