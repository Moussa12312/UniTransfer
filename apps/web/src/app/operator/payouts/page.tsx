'use client';

import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CheckCircle2, ClipboardCheck, FileText, QrCode, Search } from 'lucide-react';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch, getReceiptPdfUrl, getTicketPdfUrl } from '@/lib/api';

const STATUS_LABELS_FR: Record<string, string> = {
  AVAILABLE_FOR_PAYOUT: 'Disponible pour retrait',
  TICKET_ISSUED: 'Ticket émis (à valider)',
  TICKET_VALIDATED: 'Ticket validé (prêt)',
  PAID: 'Payé',
  UNDER_REVIEW: 'En vérification',
  CANCELLED: 'Annulé',
  PENDING_DESTINATION_SETTLEMENT: 'En attente règlement',
};

interface TransferRow {
  id: string;
  reference: string;
  status: string;
  plannedDestPaymentMethodId?: string | null;
  beneficiary: {
    firstName: string;
    lastName: string;
    phone: string;
    hasRegisteredIdNumber?: boolean;
  };
  sender: { firstName: string; lastName: string };
  corridor: { name: string };
  financialSnapshot?: {
    destinationCurrencyCode: string;
    destinationDecimals: number;
    netPayoutDestMinor: string;
  } | null;
}

function generatePayoutIdemKey(transferId: string): string {
  return typeof crypto !== 'undefined'
    ? `pay-${transferId}-${crypto.randomUUID()}`
    : `pay-${transferId}-${Date.now()}`;
}

interface CashAccount {
  id: string;
  currencyCode: string;
  availableBalanceMinor: string;
  currency: { symbol: string; decimals: number };
  paymentMethod: { id: string; name: string };
}

export default function OperatorPayoutsPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selected, setSelected] = useState<TransferRow | null>(null);
  const [payoutIdempotencyKey, setPayoutIdempotencyKey] = useState('');
  const [paymentMethodId, setPaymentMethodId] = useState('');
  const [idVerified, setIdVerified] = useState(false);
  const [idNumber, setIdNumber] = useState('');
  const [switchReason, setSwitchReason] = useState('');
  const [switchConsent, setSwitchConsent] = useState(false);
  const [issuedQr, setIssuedQr] = useState<{ code: string; qrDataUrl: string } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const { data: transfers = [], isLoading } = useQuery({
    queryKey: ['operator-payout-search', debouncedSearch],
    queryFn: () =>
      apiFetch<TransferRow[]>(
        `/transfers?search=${encodeURIComponent(debouncedSearch)}&limit=30`,
      ),
  });

  const { data: accounts = [] } = useQuery({
    queryKey: ['operator-cashbox-accounts'],
    queryFn: () => apiFetch<CashAccount[]>('/cashbox/accounts'),
  });

  const issueTicketMutation = useMutation({
    mutationFn: (transferId: string) =>
      apiFetch<{ code: string; qrDataUrl: string; expiresAt?: string }>(
        `/transfers/${transferId}/tickets`,
        { method: 'POST' },
      ),
    onSuccess: (res) => {
      setIssuedQr(res);
      setSelected((prev) => (prev ? { ...prev, status: 'TICKET_ISSUED' } : prev));
      payoutMutation.reset();
      void qc.invalidateQueries({ queryKey: ['operator-payout-search'] });
    },
  });

  const validateIssuedTicketMutation = useMutation({
    mutationFn: (code: string) =>
      apiFetch('/transfers/tickets/validate', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
    onSuccess: () => {
      setSelected((prev) => (prev ? { ...prev, status: 'TICKET_VALIDATED' } : prev));
      payoutMutation.reset();
      void qc.invalidateQueries({ queryKey: ['operator-payout-search'] });
    },
  });

  const payoutMutation = useMutation({
    mutationFn: () => {
      if (!selected) throw new Error('Aucun transfert sélectionné');
      return apiFetch<{ reference: string }>(`/transfers/${selected.id}/payout`, {
        method: 'POST',
        idempotencyKey: payoutIdempotencyKey || generatePayoutIdemKey(selected.id),
        body: JSON.stringify({
          paymentMethodId,
          beneficiaryIdVerified: idVerified,
          beneficiaryIdNumber: idNumber || undefined,
          switchReason: switchReason || undefined,
          beneficiaryConsentToSwitch: switchConsent,
        }),
      });
    },
    onSuccess: () => {
      if (selected) {
        setPayoutIdempotencyKey(generatePayoutIdemKey(selected.id));
      }
      void qc.invalidateQueries({ queryKey: ['operator-payout-search'] });
      void qc.invalidateQueries({ queryKey: ['operator-cashbox-accounts'] });
      void qc.invalidateQueries({ queryKey: ['operator-home-summary'] });
    },
  });

  const isSwitched =
    selected?.plannedDestPaymentMethodId &&
    paymentMethodId &&
    selected.plannedDestPaymentMethodId !== paymentMethodId;

  return (
    <AppShell requiredRole="OPERATOR" title="Retrait / Paiement" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3">
            <Search className="h-5 w-5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher par référence, nom bénéficiaire, téléphone ou code ticket..."
              className="flex-1 text-sm focus:outline-none"
            />
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100 overflow-hidden">
            {isLoading ? (
              <div className="p-6 text-sm text-slate-500">Recherche en cours...</div>
            ) : transfers.length === 0 ? (
              <div className="p-6 text-sm text-slate-500">
                Aucun transfert trouvé dans votre périmètre.
              </div>
            ) : (
              transfers.map((t) => {
                const payable =
                  t.status === 'AVAILABLE_FOR_PAYOUT' ||
                  t.status === 'TICKET_VALIDATED';
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelected(t);
                      setPayoutIdempotencyKey(generatePayoutIdemKey(t.id));
                      setPaymentMethodId(t.plannedDestPaymentMethodId || '');
                      setIdNumber('');
                      setIdVerified(false);
                      setIssuedQr(null);
                      payoutMutation.reset();
                    }}
                    className={`w-full text-left p-4 hover:bg-blue-50/60 transition flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 cursor-pointer ${
                      selected?.id === t.id ? 'bg-blue-50' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-sm font-bold text-[#0a2558]">
                        {t.reference}
                      </div>
                      <div className="text-sm font-semibold text-slate-800 break-words">
                        Bénéficiaire : {t.beneficiary.firstName}{' '}
                        {t.beneficiary.lastName} ({t.beneficiary.phone})
                      </div>
                      <div className="text-xs text-slate-500">{t.corridor.name}</div>
                    </div>
                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      {t.financialSnapshot && (
                        <div className="text-sm font-extrabold text-emerald-700">
                          {formatMoneyDisplay(
                            t.financialSnapshot.netPayoutDestMinor,
                            t.financialSnapshot.destinationDecimals,
                            t.financialSnapshot.destinationCurrencyCode,
                          )}
                        </div>
                      )}
                      <span
                        className={`inline-block mt-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                          t.status === 'PAID'
                            ? 'bg-emerald-100 text-emerald-800'
                            : payable
                              ? 'bg-blue-100 text-blue-800'
                              : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {STATUS_LABELS_FR[t.status] ?? t.status}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <aside className="bg-white rounded-2xl border border-slate-200 p-5 h-fit space-y-4">
          <h2 className="text-base font-bold text-[#0a2558]">
            Action de paiement
          </h2>

          {!selected ? (
            <p className="text-xs text-slate-500">
              Sélectionnez un transfert dans la liste pour vérifier l&apos;identité et procéder au paiement ou à l&apos;émission d&apos;un ticket.
            </p>
          ) : payoutMutation.isSuccess ? (
            <div className="space-y-3 text-center py-4">
              <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto" />
              <div className="font-bold text-slate-900">Paiement confirmé !</div>
              <a
                href={getReceiptPdfUrl(selected.id)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#0a2558] text-white text-xs font-semibold"
              >
                <FileText className="h-4 w-4" />
                Télécharger le reçu de paiement PDF
              </a>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[#0a2558]">
                    {selected.reference}
                  </span>
                  <a
                    href={getReceiptPdfUrl(selected.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[#0a2558] font-bold hover:bg-blue-50"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Reçu PDF
                  </a>
                </div>
                <div>
                  Bénéficiaire :{' '}
                  <strong>
                    {selected.beneficiary.firstName} {selected.beneficiary.lastName}
                  </strong>
                </div>
                <div>
                  Statut :{' '}
                  <strong className="text-[#0a2558]">
                    {STATUS_LABELS_FR[selected.status] ?? selected.status}
                  </strong>
                </div>
              </div>

              {selected.status === 'AVAILABLE_FOR_PAYOUT' && (
                <button
                  type="button"
                  onClick={() => issueTicketMutation.mutate(selected.id)}
                  disabled={issueTicketMutation.isPending}
                  className="w-full py-2.5 rounded-xl border border-orange-300 bg-orange-50 text-orange-800 text-xs font-bold flex items-center justify-center gap-2 hover:bg-orange-100 cursor-pointer"
                >
                  <QrCode className="h-4 w-4" />
                  Émettre un ticket de retrait (QR)
                </button>
              )}

              {(issuedQr || selected.status === 'TICKET_ISSUED') && (
                <div className="rounded-2xl border-2 border-orange-300 bg-gradient-to-b from-orange-50/70 to-white p-4 text-center space-y-2.5 shadow-xs">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-orange-100 text-orange-800 text-[10px] font-bold uppercase tracking-wide">
                    Ticket d&apos;autorisation de retrait
                  </div>
                  {issuedQr && (
                    <>
                      <div className="font-mono text-base font-extrabold text-[#0a2558] tracking-wider">
                        {issuedQr.code}
                      </div>
                      <img
                        src={issuedQr.qrDataUrl}
                        alt="QR Code Ticket"
                        className="w-40 h-40 mx-auto rounded-xl border border-slate-200 bg-white p-1.5"
                      />
                    </>
                  )}
                  <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    Autorisation de retrait uniquement — ne prouve pas le paiement.
                  </p>
                  <div className="flex flex-col gap-2 pt-1">
                    <a
                      href={getTicketPdfUrl(selected.id)}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full py-2 rounded-xl bg-[#0a2558] text-white text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-[#14377a]"
                    >
                      <FileText className="h-4 w-4" />
                      Télécharger / Imprimer le Ticket PDF
                    </a>
                    {issuedQr && selected.status === 'TICKET_ISSUED' && (
                      <button
                        type="button"
                        disabled={validateIssuedTicketMutation.isPending}
                        onClick={() => validateIssuedTicketMutation.mutate(issuedQr.code)}
                        className="w-full py-2 rounded-xl bg-gradient-to-r from-[#ff9f1a] to-[#eb6f05] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ClipboardCheck className="h-4 w-4" />
                        {validateIssuedTicketMutation.isPending
                          ? 'Validation...'
                          : 'Valider la présentation de ce ticket'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {selected.status === 'TICKET_ISSUED' && !issuedQr && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Un ticket est déjà émis pour ce transfert. Validez-le d&apos;abord dans{' '}
                  <strong>Valider un ticket</strong> avant de remettre les fonds.
                </div>
              )}

              {(payoutMutation.error || validateIssuedTicketMutation.error) && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                  {((payoutMutation.error || validateIssuedTicketMutation.error) as ApiError).message}
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Moyen de paiement utilisé *
                </label>
                <select
                  value={paymentMethodId}
                  onChange={(e) => setPaymentMethodId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="">Choisir dans votre caisse...</option>
                  {accounts
                    .filter(
                      (a) =>
                        !selected.financialSnapshot ||
                        a.currencyCode ===
                          selected.financialSnapshot.destinationCurrencyCode,
                    )
                    .map((a) => (
                      <option key={a.id} value={a.paymentMethod.id}>
                        {a.paymentMethod.name} (Dispo:{' '}
                        {formatMoneyDisplay(
                          a.availableBalanceMinor,
                          a.currency.decimals,
                          a.currency.symbol,
                        )}
                        )
                      </option>
                    ))}
                </select>
              </div>

              {isSwitched && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                  <div className="text-xs font-bold text-amber-900">
                    Changement de moyen (Option C)
                  </div>
                  <input
                    placeholder="Motif du changement *"
                    value={switchReason}
                    onChange={(e) => setSwitchReason(e.target.value)}
                    className="w-full rounded-lg border border-amber-300 px-2.5 py-1.5 text-xs bg-white"
                  />
                  <label className="flex items-center gap-2 text-xs text-amber-900">
                    <input
                      type="checkbox"
                      checked={switchConsent}
                      onChange={(e) => setSwitchConsent(e.target.checked)}
                    />
                    Le bénéficiaire a accepté explicitement ce changement
                  </label>
                </div>
              )}

              <input
                placeholder={
                  selected.beneficiary.hasRegisteredIdNumber
                    ? "N° de pièce d'identité du bénéficiaire (obligatoire *)"
                    : "Numéro de pièce d'identité vérifiée"
                }
                required={Boolean(selected.beneficiary.hasRegisteredIdNumber)}
                value={idNumber}
                onChange={(e) => setIdNumber(e.target.value)}
                className={`w-full rounded-xl border px-3 py-2 text-xs ${
                  selected.beneficiary.hasRegisteredIdNumber
                    ? 'border-blue-400 bg-blue-50/40'
                    : 'border-slate-300'
                }`}
              />

              <label className="flex items-start gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={idVerified}
                  onChange={(e) => setIdVerified(e.target.checked)}
                  className="mt-0.5"
                />
                Identité vérifiée et fonds remis au bénéficiaire
              </label>

              <button
                type="button"
                disabled={
                  !paymentMethodId ||
                  !idVerified ||
                  payoutMutation.isPending ||
                  (selected.status !== 'AVAILABLE_FOR_PAYOUT' &&
                    selected.status !== 'TICKET_VALIDATED')
                }
                onClick={() => payoutMutation.mutate()}
                className="w-full py-2.5 rounded-xl bg-gradient-to-r from-[#22c55e] to-[#129b47] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                <Banknote className="h-4 w-4" />
                {payoutMutation.isPending
                  ? 'Validation atomique...'
                  : 'Confirmer le paiement'}
              </button>
            </div>
          )}
        </aside>
      </div>
    </AppShell>
  );
}
