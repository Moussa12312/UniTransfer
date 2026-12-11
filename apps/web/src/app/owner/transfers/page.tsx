'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Search } from 'lucide-react';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { apiFetch, getReceiptPdfUrl } from '@/lib/api';

export default function OwnerTransfersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const { data: transfers = [], isLoading } = useQuery({
    queryKey: ['owner-transfers', search, status],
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
          originOperator: { firstName: string; lastName: string };
          financialSnapshot?: {
            netPayoutDestMinor: string;
            destinationCurrencyCode: string;
            destinationDecimals: number;
          } | null;
        }>
      >(
        `/transfers?search=${encodeURIComponent(search)}${status ? `&status=${status}` : ''}&limit=100`,
      ),
  });

  const actionMutation = useMutation({
    mutationFn: (p: { id: string; endpoint: 'mark-available' | 'review' | 'cancel' }) =>
      apiFetch(`/transfers/${p.id}/${p.endpoint}`, {
        method: 'POST',
        body: JSON.stringify({ reason: `Action propriétaire (${p.endpoint})` }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['owner-transfers'] }),
  });

  return (
    <AppShell requiredRole="OWNER" title="Tous les transferts" showBackToHome>
      <div className="space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 flex flex-col sm:flex-row gap-3">
          <div className="flex-1 flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-2 min-w-0">
            <Search className="h-4 w-4 text-slate-400 shrink-0" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Référence, expéditeur, bénéficiaire ou téléphone..."
              className="flex-1 text-xs focus:outline-none min-w-0"
            />
          </div>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="w-full sm:w-auto rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold"
          >
            <option value="">Tous les statuts</option>
            <option value="PENDING_DESTINATION_SETTLEMENT">En attente règlement</option>
            <option value="AVAILABLE_FOR_PAYOUT">Disponible</option>
            <option value="TICKET_ISSUED">Ticket émis</option>
            <option value="TICKET_VALIDATED">Ticket validé</option>
            <option value="PAID">Payé</option>
            <option value="UNDER_REVIEW">En revue / Bloqué</option>
            <option value="CANCELLED">Annulé</option>
          </select>
        </div>

        {isLoading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
            Chargement...
          </div>
        ) : transfers.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
            Aucun transfert trouvé.
          </div>
        ) : (
          <>
            {/* Vue Cartes Mobile (< md) */}
            <div className="md:hidden space-y-3">
              {transfers.map((t) => (
                <div
                  key={t.id}
                  className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2.5 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-[#0a2558]">
                        {t.reference}
                      </div>
                      <div className="text-[11px] text-slate-500">{t.corridor.name}</div>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-800 text-[10px] font-bold shrink-0">
                      {t.status}
                    </span>
                  </div>

                  <div className="text-xs text-slate-700">
                    {t.sender.firstName} {t.sender.lastName} →{' '}
                    <strong className="text-slate-900">
                      {t.beneficiary.firstName} {t.beneficiary.lastName}
                    </strong>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 gap-2 flex-wrap">
                    <div className="text-sm font-extrabold text-emerald-700">
                      {t.financialSnapshot
                        ? formatMoneyDisplay(
                            t.financialSnapshot.netPayoutDestMinor,
                            t.financialSnapshot.destinationDecimals,
                            t.financialSnapshot.destinationCurrencyCode,
                          )
                        : '—'}
                    </div>
                    <div className="flex items-center gap-3 text-xs">
                      {(t.status === 'PENDING_DESTINATION_SETTLEMENT' ||
                        t.status === 'UNDER_REVIEW') && (
                        <button
                          type="button"
                          onClick={() =>
                            actionMutation.mutate({ id: t.id, endpoint: 'mark-available' })
                          }
                          className="text-emerald-700 font-bold"
                        >
                          Rendre dispo
                        </button>
                      )}
                      {t.status !== 'PAID' &&
                        t.status !== 'CANCELLED' &&
                        t.status !== 'UNDER_REVIEW' && (
                          <button
                            type="button"
                            onClick={() =>
                              actionMutation.mutate({ id: t.id, endpoint: 'review' })
                            }
                            className="text-amber-700 font-bold"
                          >
                            Bloquer
                          </button>
                        )}
                      <a
                        href={getReceiptPdfUrl(t.id)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[#1d64f2] font-bold"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        PDF
                      </a>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            {/* Vue Tableau Desktop (md+) */}
            <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="p-3.5">Référence</th>
                    <th className="p-3.5">Corridor</th>
                    <th className="p-3.5">Expéditeur → Bénéficiaire</th>
                    <th className="p-3.5">Net destination</th>
                    <th className="p-3.5">Statut</th>
                    <th className="p-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {transfers.map((t) => (
                    <tr key={t.id}>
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
                      <td className="p-3.5 text-right space-x-2 whitespace-nowrap">
                        {(t.status === 'PENDING_DESTINATION_SETTLEMENT' ||
                          t.status === 'UNDER_REVIEW') && (
                          <button
                            type="button"
                            onClick={() =>
                              actionMutation.mutate({ id: t.id, endpoint: 'mark-available' })
                            }
                            className="text-emerald-700 font-bold hover:underline cursor-pointer"
                          >
                            Rendre dispo
                          </button>
                        )}
                        {t.status !== 'PAID' &&
                          t.status !== 'CANCELLED' &&
                          t.status !== 'UNDER_REVIEW' && (
                            <button
                              type="button"
                              onClick={() =>
                                actionMutation.mutate({ id: t.id, endpoint: 'review' })
                              }
                              className="text-amber-700 font-bold hover:underline cursor-pointer"
                            >
                              Bloquer
                            </button>
                          )}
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
        )}
      </div>
    </AppShell>
  );
}
