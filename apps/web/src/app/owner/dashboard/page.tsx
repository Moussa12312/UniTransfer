'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function OwnerDashboardDetailPage() {
  const [countryId, setCountryId] = useState('');

  const { data: countries = [] } = useQuery({
    queryKey: ['owner-countries-filter'],
    queryFn: () =>
      apiFetch<Array<{ id: string; code: string; name: string }>>('/config/countries'),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['owner-summary', countryId],
    queryFn: () =>
      apiFetch<{
        kpis: Record<string, number>;
        statusCounts: Record<string, number>;
        financialsByCurrency: Array<{
          currencyCode: string;
          sentPrincipalMinor: string;
          feesMinor: string;
          commissionsMinor: string;
          paidVolumeMinor: string;
        }>;
        liquidityByCurrency: Array<{
          currencyCode: string;
          symbol: string;
          decimals: number;
          totalAvailableMinor: string;
          totalReservedMinor: string;
        }>;
      }>(`/dashboard/owner-summary${countryId ? `?countryId=${countryId}` : ''}`),
  });

  return (
    <AppShell requiredRole="OWNER" title="Tableau de bord détaillé" showBackToHome>
      <div className="space-y-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between flex-wrap gap-3">
          <span className="text-sm font-bold text-[#0a2558]">
            Vue consolidée par devise (aucun mélange de devises)
          </span>
          <select
            value={countryId}
            onChange={(e) => setCountryId(e.target.value)}
            className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
          >
            <option value="">Tous les pays</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <div className="p-8 text-sm text-slate-500">Calcul des indicateurs...</div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#0a2558]">
                Liquidités par devise
              </h2>
              <div className="divide-y divide-slate-100">
                {data?.liquidityByCurrency.map((l) => (
                  <div key={l.currencyCode} className="py-3 flex justify-between text-sm">
                    <div>
                      <div className="font-bold text-slate-900">{l.currencyCode}</div>
                      <div className="text-xs text-amber-700">
                        Réservé :{' '}
                        {formatMoneyDisplay(l.totalReservedMinor, l.decimals, l.symbol)}
                      </div>
                    </div>
                    <div className="text-base font-extrabold text-[#0a2558]">
                      {formatMoneyDisplay(l.totalAvailableMinor, l.decimals, l.symbol)}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-[#0a2558]">
                Répartition des transferts par statut
              </h2>
              {Object.keys(data?.statusCounts ?? {}).length === 0 ? (
                <p className="text-xs text-slate-500">Aucun transfert enregistré.</p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {Object.entries(data?.statusCounts ?? {}).map(([status, count]) => (
                    <div
                      key={status}
                      className="p-3 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between text-xs"
                    >
                      <span className="font-semibold text-slate-700 truncate">
                        {status}
                      </span>
                      <span className="font-extrabold text-[#0a2558]">{count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
