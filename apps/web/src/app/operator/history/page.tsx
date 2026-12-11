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
          <div className="inline-flex bg-white border border-slate-200 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setTab('transfers')}
              className={`px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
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
              className={`px-4 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                tab === 'movements'
                  ? 'bg-[#0a2558] text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Mouvements de caisse ({movements.length})
            </button>
          </div>

          {tab === 'transfers' && (
            <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex items-center gap-2 sm:w-80">
              <Search className="h-4 w-4 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Référence, nom ou téléphone..."
                className="flex-1 text-xs focus:outline-none"
              />
            </div>
          )}
        </div>

        {tab === 'transfers' ? (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            {loadingTransfers ? (
              <div className="p-6 text-sm text-slate-500">Chargement...</div>
            ) : transfers.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">Aucun transfert enregistré.</div>
            ) : (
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
            )}
          </div>
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
            {loadingMovements ? (
              <div className="p-6 text-sm text-slate-500">Chargement...</div>
            ) : (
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
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
