'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function OwnerCommissionsPage() {
  const qc = useQueryClient();
  const [ratesDraft, setRatesDraft] = useState<Record<string, string>>({});

  const { data: summary } = useQuery({
    queryKey: ['owner-summary', ''],
    queryFn: () =>
      apiFetch<{
        financialsByCurrency: Array<{
          currencyCode: string;
          sentPrincipalMinor: string;
          feesMinor: string;
          commissionsMinor: string;
          paidVolumeMinor: string;
        }>;
      }>('/dashboard/owner-summary'),
  });

  const { data: corridors = [] } = useQuery({
    queryKey: ['owner-corridors'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          name: string;
          originCurrencyCode: string;
          destinationCurrencyCode: string;
          exchangeRates: Array<{ rate: string }>;
          feeRules: Array<{
            feeFixedOriginMinor: string;
            feePercentBps: number;
            commissionFixedOriginMinor: string;
            commissionPercentBps: number;
          }>;
        }>
      >('/config/corridors'),
  });

  const updateRate = useMutation({
    mutationFn: (p: { corridorId: string; rate: string }) =>
      apiFetch(`/config/corridors/${p.corridorId}/rate`, {
        method: 'POST',
        body: JSON.stringify({ rate: p.rate }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['owner-corridors'] }),
  });

  return (
    <AppShell requiredRole="OWNER" title="Bénéfices, taux et commissions" showBackToHome>
      <div className="space-y-6">
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {(summary?.financialsByCurrency ?? []).map((f) => (
            <div
              key={f.currencyCode}
              className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2 shadow-xs"
            >
              <div className="text-sm font-bold text-[#0a2558]">
                Devise : {f.currencyCode}
              </div>
              <div className="text-xs text-slate-600 space-y-1">
                <div>Volume envoyé (unités mineures) : {f.sentPrincipalMinor}</div>
                <div>Frais collectés : {f.feesMinor}</div>
                <div className="font-bold text-emerald-700">
                  Commissions plateforme : {f.commissionsMinor}
                </div>
              </div>
            </div>
          ))}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0a2558]">
            Taux de change & Règles actives par corridor (versionnées sans altérer l&apos;historique)
          </h2>
          <div className="divide-y divide-slate-100">
            {corridors.map((c) => {
              const currentRate = c.exchangeRates[0]?.rate ?? '—';
              const rule = c.feeRules[0];
              return (
                <div
                  key={c.id}
                  className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="text-xs space-y-1">
                    <div className="text-sm font-bold text-slate-900">{c.name}</div>
                    <div className="text-slate-600">
                      Taux actuel : <strong className="font-mono">{currentRate}</strong>
                    </div>
                    {rule && (
                      <div className="text-slate-500">
                        Frais : {rule.feeFixedOriginMinor} + {(rule.feePercentBps / 100).toFixed(2)}% •
                        Commission : {rule.commissionFixedOriginMinor} +{' '}
                        {(rule.commissionPercentBps / 100).toFixed(2)}%
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
                    <input
                      placeholder="Nouveau taux"
                      value={ratesDraft[c.id] ?? ''}
                      onChange={(e) =>
                        setRatesDraft((prev) => ({ ...prev, [c.id]: e.target.value }))
                      }
                      className="rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono w-full sm:w-36"
                    />
                    <button
                      type="button"
                      disabled={!ratesDraft[c.id] || updateRate.isPending}
                      onClick={() =>
                        updateRate.mutate({
                          corridorId: c.id,
                          rate: ratesDraft[c.id],
                        })
                      }
                      className="px-3.5 py-2 rounded-xl bg-[#0a2558] text-white text-xs font-bold disabled:opacity-50 cursor-pointer shrink-0"
                    >
                      Mettre à jour
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
