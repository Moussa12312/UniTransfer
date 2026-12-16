'use client';

import React, { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CheckCircle2, FileText, MessageCircle, Send } from 'lucide-react';
import { formatMoneyDisplay, majorToMinor } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch, getReceiptPdfUrl } from '@/lib/api';

interface CorridorItem {
  id: string;
  name: string;
  originCountryId: string;
  destinationCountryId: string;
  originCurrencyCode: string;
  destinationCurrencyCode: string;
  allowedWithdrawalModes: ('DIRECT' | 'TICKET')[];
}

interface PaymentMethodItem {
  id: string;
  name: string;
  countryId: string;
  currencyCode: string;
  category: string;
}

interface QuoteRes {
  corridorName: string;
  originCurrency: { code: string; symbol: string; decimals: number };
  destinationCurrency: { code: string; symbol: string; decimals: number };
  principalOriginMinor: string;
  feeOriginMinor: string;
  totalPaidOriginMinor: string;
  exchangeRate: string;
  netPayoutDestinationMinor: string;
  quoteToken: string;
  quoteExpiresAt: string;
}

function generateIdemKey(): string {
  return typeof crypto !== 'undefined' ? crypto.randomUUID() : `trf-${Date.now()}`;
}

export default function NewTransferPage() {
  const { user } = useAuth();
  const [corridorId, setCorridorId] = useState('');
  const [amountMajor, setAmountMajor] = useState('');
  const [originPaymentMethodId, setOriginPaymentMethodId] = useState('');
  const [withdrawalMode, setWithdrawalMode] = useState<'DIRECT' | 'TICKET'>('DIRECT');
  const [senderFirstName, setSenderFirstName] = useState('');
  const [senderLastName, setSenderLastName] = useState('');
  const [senderPhone, setSenderPhone] = useState('');
  const [benefFirstName, setBenefFirstName] = useState('');
  const [benefLastName, setBenefLastName] = useState('');
  const [benefPhone, setBenefPhone] = useState('');
  const [benefIdType, setBenefIdType] = useState('');
  const [benefIdNumber, setBenefIdNumber] = useState('');
  const [confirmFunds, setConfirmFunds] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdemKey);

  const { data: corridors = [] } = useQuery({
    queryKey: ['corridors-operator'],
    queryFn: () => apiFetch<CorridorItem[]>('/config/corridors'),
  });

  const { data: currencies = [] } = useQuery({
    queryKey: ['currencies'],
    queryFn: () =>
      apiFetch<Array<{ code: string; symbol: string; decimals: number }>>(
        '/config/currencies',
      ),
  });

  const { data: paymentMethods = [] } = useQuery({
    queryKey: ['operator-payment-methods'],
    queryFn: () => apiFetch<PaymentMethodItem[]>('/config/payment-methods'),
  });

  const originCorridors = useMemo(
    () =>
      corridors.filter((c) => !user?.country || c.originCountryId === user.country.id),
    [corridors, user],
  );

  const selectedCorridor = originCorridors.find((c) => c.id === corridorId);
  const originCurrency = currencies.find(
    (c) => c.code === selectedCorridor?.originCurrencyCode,
  );
  const compatibleOriginMethods = paymentMethods.filter(
    (pm) =>
      selectedCorridor &&
      pm.countryId === selectedCorridor.originCountryId &&
      pm.currencyCode === selectedCorridor.originCurrencyCode,
  );

  const quoteMutation = useMutation({
    mutationFn: () => {
      if (!selectedCorridor || !originCurrency) {
        throw new Error('Sélectionnez un corridor valide');
      }
      const minor = majorToMinor(amountMajor, originCurrency.decimals).toString();
      return apiFetch<QuoteRes>('/transfers/quote', {
        method: 'POST',
        body: JSON.stringify({
          corridorId: selectedCorridor.id,
          principalOriginMinor: minor,
        }),
      });
    },
  });

  const createMutation = useMutation({
    mutationFn: () => {
      if (!selectedCorridor || !originCurrency || !quoteMutation.data) {
        throw new Error('Veuillez calculer le devis avant de valider le transfert');
      }
      const minor = majorToMinor(amountMajor, originCurrency.decimals).toString();
      return apiFetch<{ id: string; reference: string; status: string }>('/transfers', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({
          corridorId: selectedCorridor.id,
          principalOriginMinor: minor,
          originPaymentMethodId,
          withdrawalMode,
          quoteToken: quoteMutation.data.quoteToken,
          sender: {
            firstName: senderFirstName,
            lastName: senderLastName,
            phone: senderPhone,
          },
          beneficiary: {
            firstName: benefFirstName,
            lastName: benefLastName,
            phone: benefPhone,
            ...(benefIdType.trim() ? { idType: benefIdType.trim() } : {}),
            ...(benefIdNumber.trim() ? { idNumber: benefIdNumber.trim() } : {}),
          },
          confirmFundsReceived: confirmFunds,
        }),
      });
    },
    onSuccess: () => {
      setIdempotencyKey(generateIdemKey());
    },
  });

  if (createMutation.isSuccess && createMutation.data) {
    const cleanPhone = (raw: string) => raw.replace(/[^\d]/g, '');
    const netText = quoteMutation.data
      ? formatMoneyDisplay(
          quoteMutation.data.netPayoutDestinationMinor,
          quoteMutation.data.destinationCurrency.decimals,
          quoteMutation.data.destinationCurrency.symbol,
        )
      : '';
    const senderWaText = encodeURIComponent(
      `UniTransfer — Transfert enregistré\nRéférence : ${createMutation.data.reference}\nBénéficiaire : ${benefFirstName} ${benefLastName}\nMontant net à recevoir : ${netText}`,
    );
    const benefWaText = encodeURIComponent(
      `UniTransfer — Vous avez reçu un transfert de ${senderFirstName} ${senderLastName}\nRéférence : ${createMutation.data.reference}\nMontant net à recevoir : ${netText}`,
    );

    return (
      <AppShell requiredRole="OPERATOR" title="Transfert créé" showBackToHome>
        <div className="max-w-xl mx-auto bg-white rounded-3xl border border-emerald-200 p-7 text-center shadow-sm space-y-4">
          <CheckCircle2 className="h-14 w-14 text-emerald-500 mx-auto" />
          <h2 className="text-2xl font-extrabold text-[#0a2558]">
            Transfert enregistré avec succès
          </h2>
          <p className="text-sm text-slate-600">
            Référence unique :{' '}
            <strong className="text-slate-900 font-mono">
              {createMutation.data.reference}
            </strong>
          </p>
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-center gap-2">
            <MessageCircle className="h-4 w-4 text-emerald-600 shrink-0" />
            <span>
              Notifications enregistrées (envoi WhatsApp automatique si la passerelle WhatsApp est configurée).
            </span>
          </div>
          <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-xl p-3">
            Rappel : le reçu de création atteste la réception des fonds à l&apos;origine et ne constitue pas une preuve de paiement au bénéficiaire.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <a
              href={getReceiptPdfUrl(createMutation.data.id)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0a2558] text-white text-sm font-semibold hover:bg-[#153b82]"
            >
              <FileText className="h-4 w-4" />
              Ouvrir le reçu PDF
            </a>
            {cleanPhone(senderPhone) && (
              <a
                href={`https://wa.me/${cleanPhone(senderPhone)}?text=${senderWaText}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp Expéditeur
              </a>
            )}
            {cleanPhone(benefPhone) && (
              <a
                href={`https://wa.me/${cleanPhone(benefPhone)}?text=${benefWaText}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-bold hover:bg-emerald-100"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp Bénéficiaire
              </a>
            )}
          </div>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell requiredRole="OPERATOR" title="Nouveau transfert" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-6 space-y-5 shadow-xs"
        >
          {(createMutation.error || quoteMutation.error) && (
            <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {((createMutation.error || quoteMutation.error) as ApiError).message}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Corridor autorisé *
              </label>
              <select
                required
                value={corridorId}
                onChange={(e) => {
                  setCorridorId(e.target.value);
                  setOriginPaymentMethodId('');
                  quoteMutation.reset();
                }}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                <option value="">Sélectionner un corridor...</option>
                {originCorridors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Montant principal ({originCurrency?.symbol ?? 'Devise'}) *
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={amountMajor}
                  onChange={(e) => {
                    setAmountMajor(e.target.value);
                    quoteMutation.reset();
                    setConfirmFunds(false);
                    setIdempotencyKey(generateIdemKey());
                  }}
                  placeholder={originCurrency?.decimals === 0 ? 'ex: 100000' : 'ex: 150.00'}
                  className="flex-1 min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => quoteMutation.mutate()}
                  disabled={!corridorId || !amountMajor || quoteMutation.isPending}
                  className="px-4 py-2 rounded-xl bg-blue-50 text-[#1d64f2] font-bold text-xs border border-blue-200 hover:bg-blue-100 disabled:opacity-50 shrink-0 cursor-pointer"
                >
                  Calculer
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Moyen de collecte origine *
              </label>
              <select
                required
                value={originPaymentMethodId}
                onChange={(e) => setOriginPaymentMethodId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                <option value="">Choisir le moyen remis par le client...</option>
                {compatibleOriginMethods.map((pm) => (
                  <option key={pm.id} value={pm.id}>
                    {pm.name} ({pm.currencyCode})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Mode de retrait à destination *
              </label>
              <select
                value={withdrawalMode}
                onChange={(e) =>
                  setWithdrawalMode(e.target.value as 'DIRECT' | 'TICKET')
                }
                className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm"
              >
                <option value="DIRECT">Paiement direct</option>
                <option value="TICKET">Par ticket de retrait (QR)</option>
              </select>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <h3 className="text-sm font-bold text-[#0a2558] mb-3">Expéditeur</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Prénom *"
                value={senderFirstName}
                onChange={(e) => setSenderFirstName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Nom *"
                value={senderLastName}
                onChange={(e) => setSenderLastName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Téléphone (+indicatif) *"
                value={senderPhone}
                onChange={(e) => setSenderPhone(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100">
            <h3 className="text-sm font-bold text-[#0a2558] mb-3">Bénéficiaire</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Prénom *"
                value={benefFirstName}
                onChange={(e) => setBenefFirstName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Nom *"
                value={benefLastName}
                onChange={(e) => setBenefLastName(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
              <input
                required
                placeholder="Téléphone (+indicatif) *"
                value={benefPhone}
                onChange={(e) => setBenefPhone(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
              <select
                value={benefIdType}
                onChange={(e) => setBenefIdType(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Type de pièce bénéficiaire (optionnel)</option>
                <option value="CNI">Carte Nationale d&apos;Identité (CNI)</option>
                <option value="PASSEPORT">Passeport</option>
                <option value="NINA">Carte NINA / Biométrique</option>
                <option value="PERMIS">Permis de conduire</option>
              </select>
              <input
                placeholder="N° pièce bénéficiaire (vérifié au paiement)"
                value={benefIdNumber}
                onChange={(e) => setBenefIdNumber(e.target.value)}
                className="rounded-xl border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-blue-50 border border-blue-200 cursor-pointer">
            <input
              type="checkbox"
              checked={confirmFunds}
              onChange={(e) => setConfirmFunds(e.target.checked)}
              className="mt-1"
            />
            <span className="text-xs font-semibold text-[#0a2558]">
              Je confirme avoir effectivement reçu les fonds de l&apos;expéditeur
              {quoteMutation.data
                ? ` (${formatMoneyDisplay(
                    quoteMutation.data.totalPaidOriginMinor,
                    quoteMutation.data.originCurrency.decimals,
                    quoteMutation.data.originCurrency.symbol,
                  )} pour ${formatMoneyDisplay(
                    quoteMutation.data.netPayoutDestinationMinor,
                    quoteMutation.data.destinationCurrency.decimals,
                    quoteMutation.data.destinationCurrency.symbol,
                  )} net au bénéficiaire)`
                : ''}{' '}
              et vérifié le récapitulatif avec le client.
            </span>
          </label>

          <button
            type="submit"
            disabled={!quoteMutation.data || !confirmFunds || createMutation.isPending}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#1a73f8] to-[#0f52d6] text-white font-bold text-sm shadow-md hover:opacity-95 disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Send className="h-4 w-4" />
            {createMutation.isPending
              ? 'Enregistrement sécurisé...'
              : 'Créer le transfert et générer le reçu'}
          </button>
        </form>

        {/* Recapitulatif financier en direct */}
        <aside className="bg-white rounded-2xl border border-slate-200 p-6 h-fit shadow-xs">
          <h2 className="text-base font-bold text-[#0a2558] mb-4">
            Récapitulatif financier
          </h2>
          {quoteMutation.data ? (
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between">
                <dt className="text-slate-500">Montant principal</dt>
                <dd className="font-semibold">
                  {formatMoneyDisplay(
                    quoteMutation.data.principalOriginMinor,
                    quoteMutation.data.originCurrency.decimals,
                    quoteMutation.data.originCurrency.symbol,
                  )}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-slate-500">Frais client</dt>
                <dd className="font-semibold">
                  {formatMoneyDisplay(
                    quoteMutation.data.feeOriginMinor,
                    quoteMutation.data.originCurrency.decimals,
                    quoteMutation.data.originCurrency.symbol,
                  )}
                </dd>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-100">
                <dt className="font-bold text-slate-800">Total à encaisser</dt>
                <dd className="font-extrabold text-[#0a2558]">
                  {formatMoneyDisplay(
                    quoteMutation.data.totalPaidOriginMinor,
                    quoteMutation.data.originCurrency.decimals,
                    quoteMutation.data.originCurrency.symbol,
                  )}
                </dd>
              </div>
              <div className="flex justify-between text-xs text-slate-500 pt-2">
                <dt>Taux figé</dt>
                <dd className="font-mono">{quoteMutation.data.exchangeRate}</dd>
              </div>
              <div className="mt-3 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex justify-between items-center">
                <span className="text-xs font-bold text-emerald-800">
                  Net bénéficiaire
                </span>
                <span className="text-lg font-extrabold text-emerald-700">
                  {formatMoneyDisplay(
                    quoteMutation.data.netPayoutDestinationMinor,
                    quoteMutation.data.destinationCurrency.decimals,
                    quoteMutation.data.destinationCurrency.symbol,
                  )}
                </span>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-slate-500">
              Choisissez un corridor, saisissez un montant puis cliquez sur{' '}
              <strong>Calculer</strong> pour prévisualiser l&apos;instantané financier exact.
            </p>
          )}
        </aside>
      </div>
    </AppShell>
  );
}
