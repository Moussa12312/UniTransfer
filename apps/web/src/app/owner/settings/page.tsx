'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Globe, PlusCircle } from 'lucide-react';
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

  return (
    <AppShell requiredRole="OWNER" title="Paramètres dynamiques" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Ajout dynamique de moyens de paiement sans developpeur */}
        <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <PlusCircle className="h-5 w-5 text-[#1d64f2]" />
            Moyens de paiement configurables
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createMethod.mutate();
            }}
            className="grid grid-cols-2 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createMethod.error && (
              <div className="col-span-2 text-xs text-red-700">
                {(createMethod.error as ApiError).message}
              </div>
            )}
            <input
              required
              placeholder="Code (ex: ML_WAVE_XOF)"
              value={pmCode}
              onChange={(e) => setPmCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <input
              required
              placeholder="Nom affiché (ex: Wave)"
              value={pmName}
              onChange={(e) => setPmName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <select
              value={pmCategory}
              onChange={(e) =>
                setPmCategory(
                  e.target.value as 'CASH' | 'MOBILE_MONEY' | 'BANK' | 'OTHER',
                )
              }
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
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
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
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
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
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
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <button
              type="submit"
              className="col-span-2 py-2 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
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
            Pays et devises configurés
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              createCountry.mutate();
            }}
            className="grid grid-cols-2 gap-2.5 bg-slate-50 p-4 rounded-xl"
          >
            {createCountry.error && (
              <div className="col-span-2 text-xs text-red-700">
                {(createCountry.error as ApiError).message}
              </div>
            )}
            <input
              required
              maxLength={2}
              placeholder="Code ISO-2 (ex: CI)"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white uppercase"
            />
            <input
              required
              placeholder="Nom (ex: Côte d'Ivoire)"
              value={countryName}
              onChange={(e) => setCountryName(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <input
              required
              placeholder="Indicatif (ex: +225)"
              value={dialCode}
              onChange={(e) => setDialCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <input
              required
              placeholder="Fuseau (ex: Africa/Abidjan)"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            />
            <select
              value={countryCurrency}
              onChange={(e) => setCountryCurrency(e.target.value)}
              className="col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white"
            >
              {currencies.map((c) => (
                <option key={c.code} value={c.code}>
                  Devise par défaut : {c.code} ({c.name})
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="col-span-2 py-2 rounded-lg bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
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
