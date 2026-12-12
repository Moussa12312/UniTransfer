'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownRight, ArrowLeftRight, Scale, Sun, Wallet } from 'lucide-react';
import { formatMoneyDisplay, majorToMinor } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch } from '@/lib/api';

interface CashAccount {
  id: string;
  currencyCode: string;
  calculatedBalanceMinor: string;
  reservedBalanceMinor: string;
  availableBalanceMinor: string;
  currency: { symbol: string; decimals: number };
  paymentMethod: { id: string; name: string };
}

interface PeerOp {
  id: string;
  firstName: string;
  lastName: string;
  agency?: { name: string } | null;
}

interface LiquidityReq {
  id: string;
  reference: string;
  requesterOperatorId: string;
  targetOperatorId: string;
  requestedAmountMinor: string;
  proposedAmountMinor?: string | null;
  agreedAmountMinor?: string | null;
  currencyCode: string;
  status: string;
  reason: string;
  requesterOperator: { firstName: string; lastName: string };
  targetOperator: { firstName: string; lastName: string };
  paymentMethod: { name: string; currency: { symbol: string; decimals: number } };
}

export default function OperatorCashboxPage() {
  const { user } = useAuth();
  const qc = useQueryClient();

  const [targetOpId, setTargetOpId] = useState('');
  const [liqMethodId, setLiqMethodId] = useState('');
  const [liqAmount, setLiqAmount] = useState('');
  const [liqReason, setLiqReason] = useState('');

  const [recAccountId, setRecAccountId] = useState('');
  const [recDeclared, setRecDeclared] = useState('');
  const [recNote, setRecNote] = useState('');

  // Sorties de caisse autorisees (M6 — POST /cashbox/outflows)
  const [outAccountId, setOutAccountId] = useState('');
  const [outType, setOutType] = useState<
    'OWNER_REMITTANCE' | 'PARTNER_RETURN' | 'AUTHORIZED_EXPENSE'
  >('OWNER_REMITTANCE');
  const [outAmount, setOutAmount] = useState('');
  const [outDest, setOutDest] = useState('');
  const [outReason, setOutReason] = useState('');

  // Ouverture de caisse (M6 — POST /cashbox/opening-declaration)
  const [openAccountId, setOpenAccountId] = useState('');
  const [openDeclared, setOpenDeclared] = useState('');
  const [openNote, setOpenNote] = useState('');

  // Ouverture de litige sur une demande de liquidites (M6 — POST /liquidity/requests/:id/dispute)
  const [disputeTargetId, setDisputeTargetId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const { data: accounts = [] } = useQuery({
    queryKey: ['operator-cashbox-accounts'],
    queryFn: () => apiFetch<CashAccount[]>('/cashbox/accounts'),
  });

  const { data: peers = [] } = useQuery({
    queryKey: ['operator-peers'],
    queryFn: () => apiFetch<PeerOp[]>('/operators/peers'),
  });

  const { data: requests = [] } = useQuery({
    queryKey: ['liquidity-requests'],
    queryFn: () => apiFetch<LiquidityReq[]>('/liquidity/requests'),
  });

  const refreshAll = () => {
    void qc.invalidateQueries({ queryKey: ['operator-cashbox-accounts'] });
    void qc.invalidateQueries({ queryKey: ['liquidity-requests'] });
    void qc.invalidateQueries({ queryKey: ['operator-home-summary'] });
  };

  const requestMutation = useMutation({
    mutationFn: () => {
      const acc = accounts.find((a) => a.paymentMethod.id === liqMethodId);
      const minor = majorToMinor(liqAmount, acc?.currency.decimals ?? 0).toString();
      return apiFetch('/liquidity/requests', {
        method: 'POST',
        body: JSON.stringify({
          targetOperatorId: targetOpId,
          paymentMethodId: liqMethodId,
          requestedAmountMinor: minor,
          reason: liqReason,
        }),
      });
    },
    onSuccess: () => {
      setLiqAmount('');
      setLiqReason('');
      refreshAll();
    },
  });

  const respondMutation = useMutation({
    mutationFn: (payload: {
      id: string;
      decision: 'ACCEPT_FULL' | 'REJECT' | 'ACCEPT_PROPOSAL';
    }) =>
      apiFetch(`/liquidity/requests/${payload.id}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision: payload.decision }),
      }),
    onSuccess: refreshAll,
  });

  const handoverMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/liquidity/requests/${id}/declare-handover`, {
        method: 'POST',
        body: JSON.stringify({ proofReference: `REF-${Date.now()}` }),
      }),
    onSuccess: refreshAll,
  });

  const confirmMutation = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/liquidity/requests/${id}/confirm-receipt`, { method: 'POST' }),
    onSuccess: refreshAll,
  });

  const reconMutation = useMutation({
    mutationFn: () => {
      const acc = accounts.find((a) => a.id === recAccountId);
      if (!acc) throw new Error('Compte requis');
      return apiFetch('/cashbox/reconciliations', {
        method: 'POST',
        body: JSON.stringify({
          liquidityAccountId: acc.id,
          declaredMinor: majorToMinor(recDeclared, acc.currency.decimals).toString(),
          note: recNote,
        }),
      });
    },
    onSuccess: () => {
      setRecDeclared('');
      setRecNote('');
      refreshAll();
    },
  });

  const outflowMutation = useMutation({
    mutationFn: () => {
      const acc = accounts.find((a) => a.id === outAccountId);
      if (!acc) throw new Error('Compte requis');
      return apiFetch('/cashbox/outflows', {
        method: 'POST',
        body: JSON.stringify({
          liquidityAccountId: acc.id,
          type: outType,
          amountMinor: majorToMinor(outAmount, acc.currency.decimals).toString(),
          destination: outDest,
          reason: outReason,
        }),
      });
    },
    onSuccess: () => {
      setOutAmount('');
      setOutDest('');
      setOutReason('');
      refreshAll();
    },
  });

  const openingMutation = useMutation({
    mutationFn: () => {
      const acc = accounts.find((a) => a.id === openAccountId);
      if (!acc) throw new Error('Compte requis');
      return apiFetch('/cashbox/opening-declaration', {
        method: 'POST',
        body: JSON.stringify({
          liquidityAccountId: acc.id,
          declaredMinor: majorToMinor(openDeclared, acc.currency.decimals).toString(),
          note: openNote || undefined,
        }),
      });
    },
    onSuccess: () => {
      setOpenDeclared('');
      setOpenNote('');
      refreshAll();
    },
  });

  const disputeMutation = useMutation({
    mutationFn: (p: { id: string; reason: string }) =>
      apiFetch(`/liquidity/requests/${p.id}/dispute`, {
        method: 'POST',
        body: JSON.stringify({ reason: p.reason }),
      }),
    onSuccess: () => {
      setDisputeTargetId(null);
      setDisputeReason('');
      refreshAll();
    },
  });

  return (
    <AppShell requiredRole="OPERATOR" title="Ma caisse & Liquidités" showBackToHome>
      <div className="space-y-6">
        {/* Comptes de liquidites strictement separes (Section 9.1) */}
        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-[#0a2558]">
                  {acc.paymentMethod.name}
                </span>
                <Wallet className="h-4 w-4 text-blue-600" />
              </div>
              <div className="text-xl font-extrabold text-slate-900">
                {formatMoneyDisplay(
                  acc.availableBalanceMinor,
                  acc.currency.decimals,
                  acc.currency.symbol,
                )}
              </div>
              <div className="text-[11px] text-slate-500 space-y-0.5">
                <div>
                  Calculé :{' '}
                  {formatMoneyDisplay(
                    acc.calculatedBalanceMinor,
                    acc.currency.decimals,
                    acc.currency.symbol,
                  )}
                </div>
                <div>
                  Réservé :{' '}
                  <span className="font-semibold text-amber-700">
                    {formatMoneyDisplay(
                      acc.reservedBalanceMinor,
                      acc.currency.decimals,
                      acc.currency.symbol,
                    )}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </section>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Demander des fonds a un collegue du meme pays (Section 10) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              requestMutation.mutate();
            }}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <ArrowLeftRight className="h-5 w-5 text-[#1d64f2]" />
              Demander des liquidités (même pays, même moyen)
            </div>

            {requestMutation.error && (
              <div className="p-2.5 rounded-xl bg-red-50 text-xs text-red-700">
                {(requestMutation.error as ApiError).message}
              </div>
            )}

            <select
              required
              value={targetOpId}
              onChange={(e) => setTargetOpId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Sélectionner un opérateur du même pays...</option>
              {peers.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName}
                  {p.agency ? ` (${p.agency.name})` : ''}
                </option>
              ))}
            </select>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                required
                value={liqMethodId}
                onChange={(e) => setLiqMethodId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Moyen...</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.paymentMethod.id}>
                    {a.paymentMethod.name} ({a.currencyCode})
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="Montant souhaité"
                value={liqAmount}
                onChange={(e) => setLiqAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>

            <input
              required
              placeholder="Motif de la demande *"
              value={liqReason}
              onChange={(e) => setLiqReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />

            <button
              type="submit"
              disabled={requestMutation.isPending || peers.length === 0}
              className="w-full py-2.5 rounded-xl bg-[#0a2558] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              Envoyer la demande de liquidités
            </button>
            {peers.length === 0 && (
              <p className="text-[11px] text-slate-500">
                Aucun autre opérateur actif dans votre pays pour le moment.
              </p>
            )}
          </form>

          {/* Rapprochement & Declaration d'ecart (Section 9.7) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              reconMutation.mutate();
            }}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <Scale className="h-5 w-5 text-amber-600" />
              Rapprochement & Déclaration d&apos;écart
            </div>

            {reconMutation.isSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-50 text-xs text-emerald-800">
                Déclaration enregistrée et auditée (aucune modification silencieuse du solde calculé).
              </div>
            )}

            <select
              required
              value={recAccountId}
              onChange={(e) => setRecAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Compte à rapprocher...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.paymentMethod.name} ({a.currencyCode})
                </option>
              ))}
            </select>

            <input
              required
              placeholder="Montant physique / constaté"
              value={recDeclared}
              onChange={(e) => setRecDeclared(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />

            <input
              required
              placeholder="Observation / justification d'écart *"
              value={recNote}
              onChange={(e) => setRecNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />

            <button
              type="submit"
              disabled={reconMutation.isPending}
              className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              Déclarer le rapprochement
            </button>
          </form>

          {/* Sortie de caisse autorisee (Audit M6) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              outflowMutation.mutate();
            }}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <ArrowDownRight className="h-5 w-5 text-rose-600" />
              Sortie de caisse autorisée
            </div>
            {outflowMutation.error && (
              <div className="p-2.5 rounded-xl bg-red-50 text-xs text-red-700">
                {(outflowMutation.error as ApiError).message}
              </div>
            )}
            {outflowMutation.isSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-50 text-xs text-emerald-800">
                Sortie de caisse enregistrée et tracée dans le journal.
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <select
                required
                value={outAccountId}
                onChange={(e) => setOutAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Compte débité...</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.paymentMethod.name} ({a.currencyCode})
                  </option>
                ))}
              </select>
              <select
                value={outType}
                onChange={(e) =>
                  setOutType(
                    e.target.value as
                      | 'OWNER_REMITTANCE'
                      | 'PARTNER_RETURN'
                      | 'AUTHORIZED_EXPENSE',
                  )
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="OWNER_REMITTANCE">Remise au Propriétaire</option>
                <option value="PARTNER_RETURN">Retour Partenaire</option>
                <option value="AUTHORIZED_EXPENSE">Dépense Autorisée</option>
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Montant de la sortie *"
                value={outAmount}
                onChange={(e) => setOutAmount(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Destinataire *"
                value={outDest}
                onChange={(e) => setOutDest(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <input
              required
              placeholder="Motif détaillé *"
              value={outReason}
              onChange={(e) => setOutReason(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={outflowMutation.isPending}
              className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              Enregistrer la sortie de caisse
            </button>
          </form>

          {/* Ouverture de caisse quotidienne (Audit M6) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              openingMutation.mutate();
            }}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <Sun className="h-5 w-5 text-blue-600" />
              Déclaration d&apos;ouverture de caisse
            </div>
            {openingMutation.error && (
              <div className="p-2.5 rounded-xl bg-red-50 text-xs text-red-700">
                {(openingMutation.error as ApiError).message}
              </div>
            )}
            {openingMutation.isSuccess && (
              <div className="p-2.5 rounded-xl bg-emerald-50 text-xs text-emerald-800">
                Déclaration d&apos;ouverture enregistrée.
              </div>
            )}
            <select
              required
              value={openAccountId}
              onChange={(e) => setOpenAccountId(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="">Compte ouvert...</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.paymentMethod.name} ({a.currencyCode})
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Solde constaté à l'ouverture *"
              value={openDeclared}
              onChange={(e) => setOpenDeclared(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Observation (optionnelle)"
              value={openNote}
              onChange={(e) => setOpenNote(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={openingMutation.isPending}
              className="w-full py-2.5 rounded-xl bg-[#1d64f2] hover:bg-[#1552cc] text-white text-sm font-bold disabled:opacity-50 cursor-pointer"
            >
              Valider l&apos;ouverture de caisse
            </button>
          </form>
        </div>

        {/* Suivi des demandes de liquidites */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-bold text-[#0a2558]">
            Demandes et transferts de liquidités internes
          </h2>
          {requests.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune demande de liquidité en cours.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {requests.map((r) => {
                const isTarget = r.targetOperatorId === user?.id;
                const isRequester = r.requesterOperatorId === user?.id;
                return (
                  <div key={r.id}>
                    <div
                      className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                    <div className="text-xs space-y-0.5">
                      <div className="font-mono font-bold text-[#0a2558]">
                        {r.reference} — {r.paymentMethod.name}
                      </div>
                      <div>
                        {r.requesterOperator.firstName} ← {r.targetOperator.firstName} •{' '}
                        <strong>
                          {formatMoneyDisplay(
                            r.agreedAmountMinor ?? r.requestedAmountMinor,
                            r.paymentMethod.currency.decimals,
                            r.paymentMethod.currency.symbol,
                          )}
                        </strong>
                      </div>
                      <div className="text-slate-500">Statut : {r.status}</div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                      {isTarget && r.status === 'SENT' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              respondMutation.mutate({ id: r.id, decision: 'ACCEPT_FULL' })
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                          >
                            Accepter & Réserver
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              respondMutation.mutate({ id: r.id, decision: 'REJECT' })
                            }
                            className="px-3 py-1.5 rounded-lg bg-red-100 text-red-700 text-xs font-bold cursor-pointer"
                          >
                            Refuser
                          </button>
                        </>
                      )}
                      {isTarget && r.status === 'ACCEPTED_RESERVED' && (
                        <button
                          type="button"
                          onClick={() => handoverMutation.mutate(r.id)}
                          className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-bold cursor-pointer"
                        >
                          Déclarer la remise
                        </button>
                      )}
                      {isRequester && r.status === 'HANDOVER_DECLARED' && (
                        <>
                          <button
                            type="button"
                            onClick={() => confirmMutation.mutate(r.id)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                          >
                            Confirmer réception réelle
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDisputeTargetId((prev) => (prev === r.id ? null : r.id))
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-bold cursor-pointer"
                          >
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Ouvrir un litige
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  {disputeTargetId === r.id && (
                    <div className="pb-3.5 flex flex-col sm:flex-row gap-2">
                      <input
                        placeholder="Décrivez le motif du litige (ex: fonds non reçus)..."
                        value={disputeReason}
                        onChange={(e) => setDisputeReason(e.target.value)}
                        className="flex-1 rounded-lg border border-red-300 px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={disputeReason.trim().length < 5 || disputeMutation.isPending}
                        onClick={() =>
                          disputeMutation.mutate({
                            id: r.id,
                            reason: disputeReason.trim(),
                          })
                        }
                        className="px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                      >
                        Transmettre au Propriétaire
                      </button>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
