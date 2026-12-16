'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Building2, Globe, PlusCircle, ShieldCheck, Sliders } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch } from '@/lib/api';

export default function OwnerSettingsPage() {
  const qc = useQueryClient();
  const { user, refreshUser } = useAuth();

  // MFA TOTP Proprietaire (Audit H4)
  const [mfaSetupData, setMfaSetupData] = useState<{
    secret: string;
    qrDataUrl: string;
  } | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');
  const [mfaDisablePwd, setMfaDisablePwd] = useState('');
  const [mfaDisableCode, setMfaDisableCode] = useState('');
  const [mfaMessage, setMfaMessage] = useState<string | null>(null);

  // Formulaire nouveau moyen de paiement dynamique (Section 5.4)
  const [pmCode, setPmCode] = useState('');
  const [pmName, setPmName] = useState('');
  const [pmCategory, setPmCategory] = useState<'CASH' | 'MOBILE_MONEY' | 'BANK' | 'OTHER'>(
    'MOBILE_MONEY',
  );
  const [pmCountryId, setPmCountryId] = useState('');
  const [pmCurrencyCode, setPmCurrencyCode] = useState('XOF');
  const [pmProvider, setPmProvider] = useState('');

  // Formulaire nouveau pays
  const [countryCode, setCountryCode] = useState('');
  const [countryName, setCountryName] = useState('');
  const [dialCode, setDialCode] = useState('+');
  const [timezone, setTimezone] = useState('Africa/Abidjan');
  const [countryCurrency, setCountryCurrency] = useState('XOF');

  // Formulaire nouvelle agence
  const [agCode, setAgCode] = useState('');
  const [agName, setAgName] = useState('');
  const [agCountryId, setAgCountryId] = useState('');
  const [agCity, setAgCity] = useState('');
  const [agPhone, setAgPhone] = useState('');

  // Formulaire nouveau corridor
  const [corName, setCorName] = useState('');
  const [corOriginCountryId, setCorOriginCountryId] = useState('');
  const [corDestCountryId, setCorDestCountryId] = useState('');
  const [corOriginCurr, setCorOriginCurr] = useState('XOF');
  const [corDestCurr, setCorDestCurr] = useState('XOF');
  const [corRate, setCorRate] = useState('1');
  const [corFeeFixed, setCorFeeFixed] = useState('1000');
  const [corFeeBps, setCorFeeBps] = useState('100');
  const [corMaxAmount, setCorMaxAmount] = useState('5000000');

  // Formulaire limites operationnelles (Audit M6)
  const [limCountryId, setLimCountryId] = useState('');
  const [limMaxTransfer, setLimMaxTransfer] = useState('');
  const [limMaxPerDay, setLimMaxPerDay] = useState('');
  const [limDelayMin, setLimDelayMin] = useState('120');

  const { data: countries = [] } = useQuery({
    queryKey: ['settings-countries'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          name: string;
          dialCode: string;
          timezone: string;
          isActive: boolean;
        }>
      >('/config/countries'),
  });

  const { data: currencies = [] } = useQuery({
    queryKey: ['settings-currencies'],
    queryFn: () =>
      apiFetch<Array<{ code: string; name: string; symbol: string; decimals: number }>>(
        '/config/currencies',
      ),
  });

  const { data: agencies = [] } = useQuery({
    queryKey: ['settings-agencies'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          name: string;
          city: string;
          isActive: boolean;
          country: { name: string };
        }>
      >('/config/agencies'),
  });

  const { data: methods = [] } = useQuery({
    queryKey: ['settings-methods'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          code: string;
          name: string;
          category: string;
          currencyCode: string;
          isActive: boolean;
          country: { name: string };
        }>
      >('/config/payment-methods'),
  });

  const { data: corridors = [] } = useQuery({
    queryKey: ['settings-corridors'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          name: string;
          originCurrencyCode: string;
          destinationCurrencyCode: string;
          status: 'ACTIVE' | 'SUSPENDED' | 'CLOSED';
          exchangeRates: Array<{ rate: string }>;
        }>
      >('/config/corridors'),
  });

  const { data: limits = [] } = useQuery({
    queryKey: ['settings-limits'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          countryId: string | null;
          currencyCode: string | null;
          maxPerLiquidityTransferMinor: string | null;
          maxLiquidityTransfersPerDay: number | null;
          confirmationDelayMinutes: number;
          isActive: boolean;
        }>
      >('/config/limits'),
  });

  const { data: superAdminActions = [] } = useQuery({
    queryKey: ['owner-superadmin-actions'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          action: string;
          reason?: string | null;
          createdAt: string;
          actor?: { firstName: string; lastName: string; email: string } | null;
        }>
      >('/audit-logs/superadmin-actions?limit=20'),
  });

  const createLimit = useMutation({
    mutationFn: () =>
      apiFetch('/config/limits', {
        method: 'POST',
        body: JSON.stringify({
          countryId: limCountryId || undefined,
          maxPerLiquidityTransferMinor: limMaxTransfer || undefined,
          maxLiquidityTransfersPerDay: limMaxPerDay ? Number(limMaxPerDay) : undefined,
          confirmationDelayMinutes: Number(limDelayMin || 120),
        }),
      }),
    onSuccess: () => {
      setLimMaxTransfer('');
      setLimMaxPerDay('');
      void qc.invalidateQueries({ queryKey: ['settings-limits'] });
    },
  });

  const toggleLimit = useMutation({
    mutationFn: (p: { id: string; isActive: boolean }) =>
      apiFetch(`/config/limits/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: p.isActive }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['settings-limits'] }),
  });

  const createMethod = useMutation({
    mutationFn: () =>
      apiFetch('/config/payment-methods', {
        method: 'POST',
        body: JSON.stringify({
          code: pmCode,
          name: pmName,
          category: pmCategory,
          countryId: pmCountryId,
          currencyCode: pmCurrencyCode,
          providerName: pmProvider || undefined,
        }),
      }),
    onSuccess: () => {
      setPmCode('');
      setPmName('');
      setPmProvider('');
      void qc.invalidateQueries({ queryKey: ['settings-methods'] });
    },
  });

  const toggleMethod = useMutation({
    mutationFn: (p: { id: string; isActive: boolean }) =>
      apiFetch(`/config/payment-methods/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: p.isActive }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['settings-methods'] }),
  });

  const createCountry = useMutation({
    mutationFn: () =>
      apiFetch('/config/countries', {
        method: 'POST',
        body: JSON.stringify({
          code: countryCode,
          name: countryName,
          dialCode,
          timezone,
          currencyCodes: [countryCurrency],
        }),
      }),
    onSuccess: () => {
      setCountryCode('');
      setCountryName('');
      void qc.invalidateQueries({ queryKey: ['settings-countries'] });
    },
  });

  const createAgency = useMutation({
    mutationFn: () =>
      apiFetch('/config/agencies', {
        method: 'POST',
        body: JSON.stringify({
          code: agCode,
          name: agName,
          countryId: agCountryId,
          city: agCity,
          phone: agPhone || undefined,
        }),
      }),
    onSuccess: () => {
      setAgCode('');
      setAgName('');
      setAgCity('');
      setAgPhone('');
      void qc.invalidateQueries({ queryKey: ['settings-agencies'] });
    },
  });

  const createCorridor = useMutation({
    mutationFn: () =>
      apiFetch('/config/corridors', {
        method: 'POST',
        body: JSON.stringify({
          name: corName,
          originCountryId: corOriginCountryId,
          destinationCountryId: corDestCountryId,
          originCurrencyCode: corOriginCurr,
          destinationCurrencyCode: corDestCurr,
          exchangeRate: corRate,
          feeFixedOriginMinor: corFeeFixed,
          feePercentBps: Number(corFeeBps || 0),
          commissionFixedOriginMinor: '0',
          commissionPercentBps: 50,
          minAmountOriginMinor: '100',
          maxAmountOriginMinor: corMaxAmount,
          allowedWithdrawalModes: ['DIRECT', 'TICKET'],
          autoAvailableOnOriginReceipt: true,
          allowDestinationMethodSwitch: true,
          ticketValidityMinutes: 1440,
          status: 'ACTIVE',
        }),
      }),
    onSuccess: () => {
      setCorName('');
      void qc.invalidateQueries({ queryKey: ['settings-corridors'] });
    },
  });

  const toggleCorridor = useMutation({
    mutationFn: (p: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      apiFetch(`/config/corridors/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: p.status }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['settings-corridors'] }),
  });

  const setupMfa = useMutation({
    mutationFn: () =>
      apiFetch<{ secret: string; qrDataUrl: string }>('/auth/mfa/setup', {
        method: 'POST',
      }),
    onSuccess: (data) => {
      setMfaSetupData(data);
      setMfaMessage(null);
    },
  });

  const enableMfa = useMutation({
    mutationFn: () =>
      apiFetch<{ mfaEnabled: boolean }>('/auth/mfa/enable', {
        method: 'POST',
        body: JSON.stringify({ code: mfaVerifyCode.trim() }),
      }),
    onSuccess: async () => {
      setMfaSetupData(null);
      setMfaVerifyCode('');
      setMfaMessage('Double authentification (MFA TOTP) activée avec succès.');
      await refreshUser();
    },
  });

  const disableMfa = useMutation({
    mutationFn: () =>
      apiFetch<{ mfaEnabled: boolean }>('/auth/mfa/disable', {
        method: 'POST',
        body: JSON.stringify({
          password: mfaDisablePwd,
          code: mfaDisableCode.trim(),
        }),
      }),
    onSuccess: async () => {
      setMfaDisablePwd('');
      setMfaDisableCode('');
      setMfaMessage('Double authentification désactivée.');
      await refreshUser();
    },
  });

  return (
    <AppShell requiredRole="OWNER" title="Paramètres dynamiques" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Securite MFA Proprietaire (TOTP — Audit H4) */}
        <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <ShieldCheck className="h-5 w-5 text-[#1d64f2]" />
              Sécurité du compte — Double authentification (MFA TOTP)
            </div>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                user?.mfaEnabled
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {user?.mfaEnabled ? 'MFA Active' : 'MFA Inactive (recommandée)'}
            </span>
          </div>

          {mfaMessage && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
              {mfaMessage}
            </div>
          )}
          {(setupMfa.error || enableMfa.error || disableMfa.error) && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {((setupMfa.error || enableMfa.error || disableMfa.error) as ApiError).message}
            </div>
          )}

          {!user?.mfaEnabled ? (
            !mfaSetupData ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50 p-4 rounded-xl">
                <p className="text-xs text-slate-600">
                  Protégez l&apos;accès Propriétaire avec une application d&apos;authentification (Google Authenticator, Apple Passwords, Authy).
                </p>
                <button
                  type="button"
                  onClick={() => setupMfa.mutate()}
                  disabled={setupMfa.isPending}
                  className="px-4 py-2 rounded-xl bg-[#0a2558] text-white text-xs font-bold shrink-0 cursor-pointer disabled:opacity-50"
                >
                  {setupMfa.isPending ? 'Génération...' : 'Configurer MFA (QR Code)'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center bg-slate-50 p-4 rounded-xl">
                <div className="flex flex-col items-center gap-2">
                  <img
                    src={mfaSetupData.qrDataUrl}
                    alt="QR Code MFA TOTP"
                    className="w-40 h-40 rounded-xl border border-slate-200 bg-white p-2"
                  />
                  <div className="text-[11px] text-slate-500 text-center">
                    Clé manuelle :{' '}
                    <span className="font-mono font-bold text-slate-800 break-all">
                      {mfaSetupData.secret}
                    </span>
                  </div>
                </div>
                <div className="space-y-3">
                  <p className="text-xs text-slate-700">
                    Scannez ce QR code puis saisissez le code à 6 chiffres généré pour activer définitivement la MFA.
                  </p>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="Code à 6 chiffres (ex: 123456)"
                    value={mfaVerifyCode}
                    onChange={(e) =>
                      setMfaVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 font-mono text-sm tracking-widest"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={mfaVerifyCode.length !== 6 || enableMfa.isPending}
                      onClick={() => enableMfa.mutate()}
                      className="flex-1 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      Activer la MFA
                    </button>
                    <button
                      type="button"
                      onClick={() => setMfaSetupData(null)}
                      className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-600 cursor-pointer"
                    >
                      Annuler
                    </button>
                  </div>
                </div>
              </div>
            )
          ) : (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 bg-slate-50 p-4 rounded-xl">
              <input
                type="password"
                placeholder="Mot de passe actuel *"
                value={mfaDisablePwd}
                onChange={(e) => setMfaDisablePwd(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                placeholder="Code MFA (6 chiffres) *"
                value={mfaDisableCode}
                onChange={(e) =>
                  setMfaDisableCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                }
                className="w-full sm:w-44 rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs tracking-widest"
              />
              <button
                type="button"
                disabled={
                  !mfaDisablePwd || mfaDisableCode.length !== 6 || disableMfa.isPending
                }
                onClick={() => disableMfa.mutate()}
                className="px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
              >
                Désactiver la MFA
              </button>
            </div>
          )}
        </section>
        {/* Agences */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <Building2 className="h-5 w-5 text-[#1d64f2]" />
            Agences ({agencies.length})
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createAgency.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createAgency.error && (
              <div className="sm:col-span-2 text-xs text-red-700">
                {(createAgency.error as ApiError).message}
              </div>
            )}
            <input
              required
              placeholder="Code (ex: SN-DKR-02)"
              value={agCode}
              onChange={(e) => setAgCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white uppercase"
            />
            <select
              required
              value={agCountryId}
              onChange={(e) => setAgCountryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              <option value="">Pays...</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Nom de l'agence *"
              value={agName}
              onChange={(e) => setAgName(e.target.value)}
              className="sm:col-span-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <input
              required
              placeholder="Ville *"
              value={agCity}
              onChange={(e) => setAgCity(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <input
              placeholder="Téléphone (optionnel)"
              value={agPhone}
              onChange={(e) => setAgPhone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <button
              type="submit"
              disabled={createAgency.isPending}
              className="sm:col-span-2 w-full py-2.5 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
            >
              Ajouter cette agence
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {agencies.map((a) => (
              <div key={a.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900">{a.name}</div>
                  <div className="text-slate-500">
                    {a.country.name} • {a.city} • <span className="font-mono">{a.code}</span>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-lg font-bold bg-emerald-100 text-emerald-800">
                  Active
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Corridors */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <ArrowLeftRight className="h-5 w-5 text-[#1d64f2]" />
            Corridors internationaux ({corridors.length})
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createCorridor.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createCorridor.error && (
              <div className="sm:col-span-2 text-xs text-red-700">
                {(createCorridor.error as ApiError).message}
              </div>
            )}
            <input
              required
              placeholder="Nom (ex: Mali (XOF) → Sénégal (XOF))"
              value={corName}
              onChange={(e) => setCorName(e.target.value)}
              className="sm:col-span-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <select
              required
              value={corOriginCountryId}
              onChange={(e) => setCorOriginCountryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              <option value="">Pays d&apos;origine...</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              required
              value={corDestCountryId}
              onChange={(e) => setCorDestCountryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              <option value="">Pays destination...</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={corOriginCurr}
              onChange={(e) => setCorOriginCurr(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  Origine : {c.code}
                </option>
              ))}
            </select>
            <select
              value={corDestCurr}
              onChange={(e) => setCorDestCurr(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  Dest : {c.code}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Taux (ex: 1 ou 655.957)"
              value={corRate}
              onChange={(e) => setCorRate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white font-mono"
            />
            <input
              required
              placeholder="Plafond max (unités mineures)"
              value={corMaxAmount}
              onChange={(e) => setCorMaxAmount(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white font-mono"
            />
            <input
              required
              placeholder="Frais fixes (mineurs)"
              value={corFeeFixed}
              onChange={(e) => setCorFeeFixed(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white font-mono"
            />
            <input
              required
              placeholder="Frais % (bps: 100=1%)"
              value={corFeeBps}
              onChange={(e) => setCorFeeBps(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white font-mono"
            />
            <button
              type="submit"
              disabled={createCorridor.isPending}
              className="sm:col-span-2 w-full py-2.5 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
            >
              Ouvrir ce corridor
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {corridors.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900">{c.name}</div>
                  <div className="text-slate-500">
                    Taux : <span className="font-mono">{c.exchangeRates[0]?.rate ?? '—'}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    toggleCorridor.mutate({
                      id: c.id,
                      status: c.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                    })
                  }
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                    c.status === 'ACTIVE'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {c.status}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Moyens de paiement configurables */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <PlusCircle className="h-5 w-5 text-[#1d64f2]" />
            Moyens de paiement configurables ({methods.length})
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMethod.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createMethod.error && (
              <div className="sm:col-span-2 text-xs text-red-700">
                {(createMethod.error as ApiError).message}
              </div>
            )}
            <input
              required
              placeholder="Code (ex: ML_WAVE_XOF)"
              value={pmCode}
              onChange={(e) => setPmCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white uppercase"
            />
            <input
              required
              placeholder="Nom affiché (ex: Wave)"
              value={pmName}
              onChange={(e) => setPmName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <select
              value={pmCategory}
              onChange={(e) =>
                setPmCategory(
                  e.target.value as 'CASH' | 'MOBILE_MONEY' | 'BANK' | 'OTHER',
                )
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              <option value="MOBILE_MONEY">Portefeuille mobile</option>
              <option value="CASH">Espèces</option>
              <option value="BANK">Banque</option>
              <option value="OTHER">Autre</option>
            </select>
            <select
              required
              value={pmCountryId}
              onChange={(e) => setPmCountryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              <option value="">Pays...</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={pmCurrencyCode}
              onChange={(e) => setPmCurrencyCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
            <input
              placeholder="Fournisseur (optionnel)"
              value={pmProvider}
              onChange={(e) => setPmProvider(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <button
              type="submit"
              className="sm:col-span-2 w-full py-2.5 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
            >
              Ajouter ce moyen de paiement
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {methods.map((m) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900">
                    {m.name} ({m.currencyCode})
                  </div>
                  <div className="text-slate-500">
                    {m.country.name} • {m.category} •{' '}
                    <span className="font-mono">{m.code}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    toggleMethod.mutate({ id: m.id, isActive: !m.isActive })
                  }
                  className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                    m.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {m.isActive ? 'Actif' : 'Désactivé'}
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Pays configures dynamiquement */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <Globe className="h-5 w-5 text-[#1d64f2]" />
            Pays et devises configurés ({countries.length})
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createCountry.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createCountry.error && (
              <div className="sm:col-span-2 text-xs text-red-700">
                {(createCountry.error as ApiError).message}
              </div>
            )}
            <input
              required
              maxLength={2}
              placeholder="Code ISO-2 (ex: CI)"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white uppercase"
            />
            <input
              required
              placeholder="Nom (ex: Côte d'Ivoire)"
              value={countryName}
              onChange={(e) => setCountryName(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <input
              required
              placeholder="Indicatif (ex: +225)"
              value={dialCode}
              onChange={(e) => setDialCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <input
              required
              placeholder="Fuseau (ex: Africa/Abidjan)"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            />
            <select
              value={countryCurrency}
              onChange={(e) => setCountryCurrency(e.target.value)}
              className="sm:col-span-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-xs bg-white"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  Devise par défaut : {c.code} ({c.name})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="sm:col-span-2 w-full py-2.5 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
            >
              Ajouter ce pays
            </button>
          </form>

          <div className="divide-y divide-slate-100">
            {countries.map((c) => (
              <div key={c.id} className="py-2.5 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-900">
                    {c.name} ({c.code})
                  </div>
                  <div className="text-slate-500">
                    {c.dialCode} • {c.timezone}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg font-bold ${
                    c.isActive
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {c.isActive ? 'Actif' : 'Inactif'}
                </span>
              </div>
            ))}
          </div>
        </section>

        {/* Limites operationnelles (Audit M6) */}
        <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <Sliders className="h-5 w-5 text-[#1d64f2]" />
            Limites opérationnelles des transferts de liquidités ({limits.length})
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              createLimit.mutate();
            }}
            className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createLimit.error && (
              <div className="sm:col-span-4 text-xs text-red-700">
                {(createLimit.error as ApiError).message}
              </div>
            )}
            <select
              value={limCountryId}
              onChange={(e) => setLimCountryId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              <option value="">Tous les pays (global)</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <input
              placeholder="Plafond par demande (mineurs)"
              value={limMaxTransfer}
              onChange={(e) => setLimMaxTransfer(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white font-mono"
            />
            <input
              type="number"
              min={1}
              placeholder="Max demandes / jour"
              value={limMaxPerDay}
              onChange={(e) => setLimMaxPerDay(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <div className="flex gap-2">
              <input
                type="number"
                min={5}
                placeholder="Délai (min)"
                value={limDelayMin}
                onChange={(e) => setLimDelayMin(e.target.value)}
                className="w-24 rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
              />
              <button
                type="submit"
                disabled={createLimit.isPending}
                className="flex-1 py-2 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
              >
                Ajouter
              </button>
            </div>
          </form>
          {limits.length > 0 && (
            <div className="divide-y divide-slate-100">
              {limits.map((l) => (
                <div key={l.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">
                      Plafond demande :{' '}
                      <span className="font-mono">
                        {l.maxPerLiquidityTransferMinor ?? 'Illimité'}
                      </span>{' '}
                      • Max/jour : {l.maxLiquidityTransfersPerDay ?? '—'} • Expiration :{' '}
                      {l.confirmationDelayMinutes} min
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleLimit.mutate({ id: l.id, isActive: !l.isActive })}
                    className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                      l.isActive
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {l.isActive ? 'Active' : 'Désactivée'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Transparence & Audit des interventions Super Admin sur ce compte (Re-Audit N2) */}
        <section className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <ShieldCheck className="h-5 w-5 text-violet-600" />
              Journal des actions Super Admin sur mon compte
            </div>
            <span className="text-[11px] font-semibold text-slate-500">
              {superAdminActions.length} entrée(s)
            </span>
          </div>
          {superAdminActions.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucune action administrative Super Admin enregistrée sur votre compte.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {superAdminActions.map((entry) => (
                <div
                  key={entry.id}
                  className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[#0a2558]">
                      {entry.action}
                    </span>
                    {entry.reason && (
                      <span className="text-slate-600"> — {entry.reason}</span>
                    )}
                    {entry.actor && (
                      <div className="text-[11px] text-slate-500">
                        Par {entry.actor.firstName} {entry.actor.lastName} ({entry.actor.email})
                      </div>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 shrink-0">
                    {new Date(entry.createdAt).toLocaleString('fr-FR')}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
