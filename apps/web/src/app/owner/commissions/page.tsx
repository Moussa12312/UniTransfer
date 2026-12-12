'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatMoneyDisplay, majorToMinor } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

interface CurrencyInfo {
  code: string;
  symbol: string;
  decimals: number;
}

export default function OwnerCommissionsPage() {
  const qc = useQueryClient();
  const [ratesDraft, setRatesDraft] = useState<Record<string, string>>({});
  const [feeEditId, setFeeEditId] = useState<string | null>(null);
  const [feeFixedMajor, setFeeFixedMajor] = useState('');
  const [feePercentStr, setFeePercentStr] = useState('');
  const [commFixedMajor, setCommFixedMajor] = useState('');
  const [commPercentStr, setCommPercentStr] = useState('');

  const { data: currencies = [] } = useQuery({
    queryKey: ['settings-currencies'],
    queryFn: () => apiFetch<CurrencyInfo[]>('/config/currencies'),
  });

  const currencyMap = useMemo(() => {
    const map = new Map<string, CurrencyInfo>();
    for (const c of currencies) map.set(c.code, c);
    return map;
  }, [currencies]);

  const fmt = (minor: string, code: string) => {
    const cur = currencyMap.get(code);
    return formatMoneyDisplay(minor, cur?.decimals ?? 0, cur?.symbol ?? code);
  };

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
    onSuccess: (_res, vars) => {
      setRatesDraft((prev) => ({ ...prev, [vars.corridorId]: '' }));
      void qc.invalidateQueries({ queryKey: ['owner-corridors'] });
    },
  });

  const updateFees = useMutation({
    mutationFn: (p: { corridorId: string; originCurrencyCode: string }) => {
      const decimals = currencyMap.get(p.originCurrencyCode)?.decimals ?? 0;
      const feeFixedOriginMinor = majorToMinor(feeFixedMajor || '0', decimals).toString();
      const commissionFixedOriginMinor = majorToMinor(commFixedMajor || '0', decimals).toString();
      const feePercentBps = Math.round(Number(feePercentStr.replace(',', '.') || '0') * 100);
      const commissionPercentBps = Math.round(Number(commPercentStr.replace(',', '.') || '0') * 100);
      return apiFetch(`/config/corridors/${p.corridorId}/fees`, {
        method: 'POST',
        body: JSON.stringify({
          feeFixedOriginMinor,
          feePercentBps,
          commissionFixedOriginMinor,
          commissionPercentBps,
        }),
      });
    },
    onSuccess: () => {
      setFeeEditId(null);
      void qc.invalidateQueries({ queryKey: ['owner-corridors'] });
    },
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
              <div className="text-xs text-slate-600 space-y-1.5">
                <div className="flex justify-between">
                  <span>Volume envoyé :</span>
                  <strong className="text-slate-900">
                    {fmt(f.sentPrincipalMinor, f.currencyCode)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Volume payé :</span>
                  <strong className="text-slate-900">
                    {fmt(f.paidVolumeMinor, f.currencyCode)}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span>Frais collectés :</span>
                  <strong className="text-slate-900">
                    {fmt(f.feesMinor, f.currencyCode)}
                  </strong>
                </div>
                <div className="flex justify-between pt-1.5 border-t border-slate-100 font-bold text-emerald-700">
                  <span>Commissions plateforme :</span>
                  <span>{fmt(f.commissionsMinor, f.currencyCode)}</span>
                </div>
              </div>
            </div>
          ))}
        </section>

        <section className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0a2558]">
            Taux de change & Règles actives par corridor (versionnées sans altérer l&apos;historique)
          </h2>

          {(updateRate.error || updateFees.error) && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {((updateRate.error || updateFees.error) as ApiError).message}
            </div>
          )}

          <div className="divide-y divide-slate-100">
            {corridors.map((c) => {
              const currentRate = c.exchangeRates[0]?.rate ?? '—';
              const rule = c.feeRules[0];
              const isEditingFees = feeEditId === c.id;
              return (
                <div key={c.id} className="py-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="text-xs space-y-1">
                      <div className="text-sm font-bold text-slate-900">{c.name}</div>
                      <div className="text-slate-600">
                        Taux actuel : <strong className="font-mono">{currentRate}</strong>
                      </div>
                      {rule && (
                        <div className="text-slate-500">
                          Frais :{' '}
                          <strong>{fmt(rule.feeFixedOriginMinor, c.originCurrencyCode)}</strong> +{' '}
                          {(rule.feePercentBps / 100).toFixed(2)}% • Commission :{' '}
                          <strong>
                            {fmt(rule.commissionFixedOriginMinor, c.originCurrencyCode)}
                          </strong>{' '}
                          + {(rule.commissionPercentBps / 100).toFixed(2)}%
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
                        Mettre à jour taux
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingFees) {
                            setFeeEditId(null);
                          } else {
                            setFeeEditId(c.id);
                            setFeeFixedMajor('0');
                            setFeePercentStr(
                              rule ? (rule.feePercentBps / 100).toFixed(2) : '1.50',
                            );
                            setCommFixedMajor('0');
                            setCommPercentStr(
                              rule ? (rule.commissionPercentBps / 100).toFixed(2) : '0.50',
                            );
                          }
                        }}
                        className="px-3 py-2 rounded-xl bg-blue-50 text-[#1d64f2] border border-blue-200 text-xs font-bold cursor-pointer shrink-0"
                      >
                        {isEditingFees ? 'Fermer frais' : 'Modifier frais'}
                      </button>
                    </div>
                  </div>

                  {isEditingFees && (
                    <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Frais fixe ({c.originCurrencyCode})
                        </label>
                        <input
                          value={feeFixedMajor}
                          onChange={(e) => setFeeFixedMajor(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Frais % (ex: 1.5)
                        </label>
                        <input
                          value={feePercentStr}
                          onChange={(e) => setFeePercentStr(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Comm. fixe ({c.originCurrencyCode})
                        </label>
                        <input
                          value={commFixedMajor}
                          onChange={(e) => setCommFixedMajor(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Comm. % (ex: 0.5)
                        </label>
                        <input
                          value={commPercentStr}
                          onChange={(e) => setCommPercentStr(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={updateFees.isPending}
                        onClick={() =>
                          updateFees.mutate({
                            corridorId: c.id,
                            originCurrencyCode: c.originCurrencyCode,
                          })
                        }
                        className="py-2 px-3 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Enregistrer frais
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
