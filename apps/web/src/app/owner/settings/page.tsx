'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeftRight, Building2, Globe, PlusCircle } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

export default function OwnerSettingsPage() {
  const qc = useQueryClient();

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

  return (
    <AppShell requiredRole="OWNER" title="Paramètres dynamiques" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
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
      </div>
    </AppShell>
  );
}
