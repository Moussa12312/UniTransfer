'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Landmark } from 'lucide-react';
import { formatMoneyDisplay, majorToMinor } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

interface CashAccount {
  id: string;
  currencyCode: string;
  availableBalanceMinor: string;
  currency: { symbol: string; decimals: number };
  paymentMethod: { name: string };
}

export default function OperatorDepositsPage() {
  const qc = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [amountMajor, setAmountMajor] = useState('');
  const [source, setSource] = useState('Propriétaire');
  const [refExt, setRefExt] = useState('');
  const [note, setNote] = useState('');

  const { data: accounts = [] } = useQuery({
    queryKey: ['operator-cashbox-accounts'],
    queryFn: () => apiFetch<CashAccount[]>('/cashbox/accounts'),
  });

  const { data: deposits = [] } = useQuery({
    queryKey: ['operator-deposits-list'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          reference: string;
          amountDeltaMinor: string;
          sourceOrDest: string | null;
          createdAt: string;
          liquidityAccount: {
            paymentMethod: { name: string };
            currency: { symbol: string; decimals: number };
          };
        }>
      >('/cashbox/movements?type=DEPOSIT_SUPPLY&limit=20'),
  });

  const selectedAcc = accounts.find((a) => a.id === accountId);

  const depositMutation = useMutation({
    mutationFn: () => {
      if (!selectedAcc) throw new Error('Choisissez un compte de caisse');
      const minor = majorToMinor(amountMajor, selectedAcc.currency.decimals).toString();
      return apiFetch<{ status: string; requiresApproval?: boolean; message?: string }>(
        '/cashbox/deposits',
        {
          method: 'POST',
          body: JSON.stringify({
            liquidityAccountId: selectedAcc.id,
            amountMinor: minor,
            source,
            referenceExternal: refExt || undefined,
            note: note || undefined,
          }),
        },
      );
    },
    onSuccess: () => {
      setAmountMajor('');
      setRefExt('');
      setNote('');
      void qc.invalidateQueries({ queryKey: ['operator-deposits-list'] });
      void qc.invalidateQueries({ queryKey: ['operator-cashbox-accounts'] });
      void qc.invalidateQueries({ queryKey: ['operator-home-summary'] });
    },
  });

  return (
    <AppShell requiredRole="OPERATOR" title="Dépôts / Approvisionnements" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            depositMutation.mutate();
          }}
          className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 shadow-xs h-fit"
        >
          <h2 className="text-base font-bold text-[#0a2558]">
            Enregistrer un approvisionnement reçu
          </h2>

          {depositMutation.error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {(depositMutation.error as ApiError).message}
            </div>
          )}

          {depositMutation.isSuccess && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                depositMutation.data?.requiresApproval
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {depositMutation.data?.requiresApproval
                ? depositMutation.data.message ||
                  'Dépôt au-dessus du seuil : enregistré en attente d’approbation du propriétaire.'
                : 'Approvisionnement crédité et notifié au propriétaire.'}
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Compte de caisse concerné *
            </label>
            <select
              required
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
            >
              <option value="">Sélectionner un moyen de paiement...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.paymentMethod.name} ({a.currencyCode}) — Actuel:{' '}
                  {formatMoneyDisplay(
                    a.availableBalanceMinor,
                    a.currency.decimals,
                    a.currency.symbol,
                  )}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Montant reçu ({selectedAcc?.currency.symbol ?? ''}) *
              </label>
              <input
                required
                value={amountMajor}
                onChange={(e) => setAmountMajor(e.target.value)}
                placeholder="ex: 500000"
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Source *
              </label>
              <select
                value={source}
                onChange={(e) => setSource(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                <option value="Propriétaire">Propriétaire</option>
                <option value="Partenaire">Partenaire</option>
                <option value="Autre agence">Autre agence</option>
                <option value="Autre source autorisée">Autre source autorisée</option>
              </select>
            </div>
          </div>

          <input
            placeholder="Référence de reçu / transaction bancaire ou mobile"
            value={refExt}
            onChange={(e) => setRefExt(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
          />

          <textarea
            rows={2}
            placeholder="Commentaire (optionnel)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
          />

          <button
            type="submit"
            disabled={depositMutation.isPending}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#7c5dfa] to-[#5633d6] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <Landmark className="h-4 w-4" />
            {depositMutation.isPending ? 'Enregistrement...' : 'Confirmer le dépôt reçu'}
          </button>
        </form>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs">
          <h2 className="text-base font-bold text-[#0a2558] mb-4">
            Derniers dépôts enregistrés
          </h2>
          {deposits.length === 0 ? (
            <p className="text-xs text-slate-500">Aucun dépôt enregistré.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {deposits.map((d) => (
                <div key={d.id} className="py-3 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-mono text-xs font-bold text-[#0a2558]">
                      {d.reference}
                    </div>
                    <div className="text-xs text-slate-600">
                      {d.liquidityAccount.paymentMethod.name} • {d.sourceOrDest}
                    </div>
                  </div>
                  <div className="text-sm font-extrabold text-emerald-700">
                    +
                    {formatMoneyDisplay(
                      d.amountDeltaMinor,
                      d.liquidityAccount.currency.decimals,
                      d.liquidityAccount.currency.symbol,
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
