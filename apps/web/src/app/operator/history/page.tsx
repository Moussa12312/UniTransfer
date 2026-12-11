'use client';

import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Search } from 'lucide-react';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, getReceiptPdfUrl } from '@/lib/api';

export default function OperatorHistoryPage() {
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'transfers' | 'movements'>('transfers');

  const { data: transfers = [], isLoading: loadingTransfers } = useQuery({
    queryKey: ['op-history-transfers', search],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          reference: string;
          status: string;
          createdAt: string;
          corridor: { name: string };
          sender: { firstName: string; lastName: string };
          beneficiary: { firstName: string; lastName: string };
          financialSnapshot?: {
            totalPaidOriginMinor: string;
            originCurrencyCode: string;
            originDecimals: number;
            netPayoutDestMinor: string;
            destinationCurrencyCode: string;
            destinationDecimals: number;
          } | null;
        }>
      >(`/transfers?search=${encodeURIComponent(search)}&limit=50`),
  });

  const { data: movements = [], isLoading: loadingMovements } = useQuery({
    queryKey: ['op-history-movements'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          reference: string;
          type: string;
          amountDeltaMinor: string;
          balanceAfterMinor: string;
          reason: string | null;
          createdAt: string;
          liquidityAccount: {
            paymentMethod: { name: string };
            currency: { symbol: string; decimals: number };
          };
        }>
      >('/cashbox/movements?limit=60'),
  });

  return (
    <AppShell requiredRole="OPERATOR" title="Historique des opérations" showBackToHome>
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          <div className="grid grid-cols-2 sm:inline-flex bg-white border border-slate-200 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setTab('transfers')}
              className={`px-3 sm:px-4 py-2 sm:py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                tab === 'transfers'
                  ? 'bg-[#0a2558] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Transferts ({transfers.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('movements')}
              className={`px-3 sm:px-4 py-2 sm:py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                tab === 'movements'
                  ? 'bg-[#0a2558] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Caisse ({movements.length})
            </button>
          </div>

          {tab === 'transfers' && (
            <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex items-center gap-2 w-full sm:w-80">
              <Search className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Référence, nom ou téléphone..."
                className="flex-1 text-xs focus:outline-none min-w-0"
              />
            </div>
          )}
        </div>

        {tab === 'transfers' ? (
          loadingTransfers ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
              Chargement...
            </div>
          ) : transfers.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
              Aucun transfert enregistré.
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="md:hidden space-y-3">
                {transfers.map((t) => (
                  <div
                    key={t.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-mono text-xs font-bold text-[#0a2558]">
                          {t.reference}
                        </div>
                        <div className="text-[11px] text-slate-500">{t.corridor.name}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[10px] font-bold">
                        {t.status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-700">
                      {t.sender.firstName} {t.sender.lastName} →{' '}
                      <strong>
                        {t.beneficiary.firstName} {t.beneficiary.lastName}
                      </strong>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                      <span className="text-sm font-extrabold text-emerald-700">
                        {t.financialSnapshot
                          ? formatMoneyDisplay(
                              t.financialSnapshot.netPayoutDestMinor,
                              t.financialSnapshot.destinationDecimals,
                              t.financialSnapshot.destinationCurrencyCode,
                            )
                          : '—'}
                      </span>
                      <a
                        href={getReceiptPdfUrl(t.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-[#1d64f2] font-bold"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Reçu PDF
                      </a>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3.5">Référence</th>
                      <th className="p-3.5">Corridor</th>
                      <th className="p-3.5">Expéditeur → Bénéficiaire</th>
                      <th className="p-3.5">Net à recevoir</th>
                      <th className="p-3.5">Statut</th>
                      <th className="p-3.5 text-right">Reçu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {transfers.map((t) => (
                      <tr key={t.id} className="hover:bg-slate-50/60">
                        <td className="p-3.5 font-mono font-bold text-[#0a2558]">
                          {t.reference}
                        </td>
                        <td className="p-3.5">{t.corridor.name}</td>
                        <td className="p-3.5">
                          {t.sender.firstName} {t.sender.lastName} →{' '}
                          <strong>
                            {t.beneficiary.firstName} {t.beneficiary.lastName}
                          </strong>
                        </td>
                        <td className="p-3.5 font-bold text-emerald-700">
                          {t.financialSnapshot
                            ? formatMoneyDisplay(
                                t.financialSnapshot.netPayoutDestMinor,
                                t.financialSnapshot.destinationDecimals,
                                t.financialSnapshot.destinationCurrencyCode,
                              )
                            : '—'}
                        </td>
                        <td className="p-3.5">
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 font-semibold">
                            {t.status}
                          </span>
                        </td>
                        <td className="p-3.5 text-right">
                          <a
                            href={getReceiptPdfUrl(t.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#1d64f2] font-bold hover:underline"
                          >
                            <FileText className="h-3.5 w-3.5" />
                            PDF
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : loadingMovements ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
            Chargement...
          </div>
        ) : (
          <>
            {/* Mobile cards for movements */}
            <div className="md:hidden space-y-2.5">
              {movements.map((m) => {
                const isPositive = !m.amountDeltaMinor.startsWith('-');
                return (
                  <div
                    key={m.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5 shadow-xs text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#0a2558]">
                        {m.reference}
                      </span>
                      <span
                        className={`text-sm font-extrabold ${
                          isPositive ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {isPositive ? '+' : ''}
                        {formatMoneyDisplay(
                          m.amountDeltaMinor,
                          m.liquidityAccount.currency.decimals,
                          m.liquidityAccount.currency.symbol,
                        )}
                      </span>
                    </div>
                    <div className="text-slate-700 font-medium">
                      {m.liquidityAccount.paymentMethod.name} • {m.type}
                    </div>
                    <div className="text-[11px] text-slate-500 flex justify-between gap-2">
                      <span className="truncate">{m.reason || '—'}</span>
                      <span className="shrink-0 font-semibold">
                        Solde:{' '}
                        {formatMoneyDisplay(
                          m.balanceAfterMinor,
                          m.liquidityAccount.currency.decimals,
                          m.liquidityAccount.currency.symbol,
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-3.5">Référence</th>
                    <th className="p-3.5">Type</th>
                    <th className="p-3.5">Moyen</th>
                    <th className="p-3.5">Montant</th>
                    <th className="p-3.5">Solde après</th>
                    <th className="p-3.5">Motif</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {movements.map((m) => {
                    const isPositive = !m.amountDeltaMinor.startsWith('-');
                    return (
                      <tr key={m.id}>
                        <td className="p-3.5 font-mono font-bold text-[#0a2558]">
                          {m.reference}
                        </td>
                        <td className="p-3.5 font-medium">{m.type}</td>
                        <td className="p-3.5">{m.liquidityAccount.paymentMethod.name}</td>
                        <td
                          className={`p-3.5 font-bold ${
                            isPositive ? 'text-emerald-700' : 'text-red-700'
                          }`}
                        >
                          {isPositive ? '+' : ''}
                          {formatMoneyDisplay(
                            m.amountDeltaMinor,
                            m.liquidityAccount.currency.decimals,
                            m.liquidityAccount.currency.symbol,
                          )}
                        </td>
                        <td className="p-3.5 font-semibold">
                          {formatMoneyDisplay(
                            m.balanceAfterMinor,
                            m.liquidityAccount.currency.decimals,
                            m.liquidityAccount.currency.symbol,
                          )}
                        </td>
                        <td className="p-3.5 text-slate-500">{m.reason || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
