'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldBan, UserPlus } from 'lucide-react';
import { formatMoneyDisplay } from '@unitransfer/shared';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

export default function OwnerOperatorsPage() {
  const qc = useQueryClient();
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [countryId, setCountryId] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [selectedMethods, setSelectedMethods] = useState<string[]>([]);

  const { data: operators = [], isLoading } = useQuery({
    queryKey: ['owner-operators'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          operatorCode: string | null;
          firstName: string;
          lastName: string;
          email: string;
          status: string;
          liquidityBlocked: boolean;
          country?: { name: string } | null;
          agency?: { name: string } | null;
          liquidityAccounts: Array<{
            id: string;
            availableBalanceMinor: string;
            currency: { symbol: string; decimals: number };
            paymentMethod: { name: string };
          }>;
        }>
      >('/operators'),
  });

  const { data: countries = [] } = useQuery({
    queryKey: ['owner-countries-filter'],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string }>>('/config/countries'),
  });

  const { data: agencies = [] } = useQuery({
    queryKey: ['owner-agencies', countryId],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; countryId: string }>>(
        `/config/agencies${countryId ? `?countryId=${countryId}` : ''}`,
      ),
  });

  const { data: methods = [] } = useQuery({
    queryKey: ['owner-methods', countryId],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; currencyCode: string }>>(
        `/config/payment-methods${countryId ? `?countryId=${countryId}` : ''}`,
      ),
  });

  const createOp = useMutation({
    mutationFn: () =>
      apiFetch('/operators', {
        method: 'POST',
        body: JSON.stringify({
          firstName,
          lastName,
          email,
          phone,
          password,
          countryId,
          agencyId,
          paymentMethodIds: selectedMethods,
        }),
      }),
    onSuccess: () => {
      setFirstName('');
      setLastName('');
      setEmail('');
      setPhone('');
      setPassword('');
      setSelectedMethods([]);
      void qc.invalidateQueries({ queryKey: ['owner-operators'] });
    },
  });

  const toggleStatus = useMutation({
    mutationFn: (p: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      apiFetch(`/operators/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: p.status, reason: 'Action propriétaire' }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['owner-operators'] }),
  });

  const toggleLiqBlock = useMutation({
    mutationFn: (p: { id: string; blocked: boolean }) =>
      apiFetch(`/operators/${p.id}/liquidity-block`, {
        method: 'PATCH',
        body: JSON.stringify({
          blocked: p.blocked,
          reason: p.blocked
            ? 'Blocage préventif transferts de liquidités'
            : 'Levée du blocage liquidités',
        }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['owner-operators'] }),
  });

  return (
    <AppShell requiredRole="OWNER" title="Gestion des opérateurs" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createOp.mutate();
          }}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 h-fit"
        >
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <UserPlus className="h-5 w-5 text-[#1d64f2]" />
            Créer un opérateur
          </div>
          {createOp.error && (
            <div className="p-2.5 rounded-xl bg-red-50 text-xs text-red-700">
              {(createOp.error as ApiError).message}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Prénom"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
            <input
              required
              placeholder="Nom"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <input
            required
            type="email"
            placeholder="E-mail professionnel"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            required
            placeholder="Téléphone (+indicatif)"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <input
            required
            type="password"
            minLength={10}
            placeholder="Mot de passe initial (10 car. min)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          />
          <select
            required
            value={countryId}
            onChange={(e) => {
              setCountryId(e.target.value);
              setAgencyId('');
              setSelectedMethods([]);
            }}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="">Pays d&apos;affectation...</option>
            {countries.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          <select
            required
            value={agencyId}
            onChange={(e) => setAgencyId(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
          >
            <option value="">Agence...</option>
            {agencies.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          {methods.length > 0 && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-bold text-slate-600">
                Moyens de paiement autorisés :
              </div>
              <div className="flex flex-wrap gap-1.5">
                {methods.map((m) => {
                  const active = selectedMethods.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setSelectedMethods((prev) =>
                          active ? prev.filter((id) => id !== m.id) : [...prev, m.id],
                        )
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        active
                          ? 'bg-[#0a2558] text-white border-[#0a2558]'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {m.name} ({m.currencyCode})
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={createOp.isPending}
            className="w-full py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
          >
            Créer et ouvrir les caisses
          </button>
        </form>

        <div className="lg:col-span-2 space-y-3">
          {isLoading ? (
            <div className="p-6 text-sm text-slate-500">Chargement des opérateurs...</div>
          ) : (
            operators.map((op) => (
              <div
                key={op.id}
                className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="font-bold text-slate-900">
                      {op.firstName} {op.lastName}{' '}
                      <span className="font-mono text-xs text-slate-500">
                        ({op.operatorCode})
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {op.email} • {op.country?.name} / {op.agency?.name}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        toggleStatus.mutate({
                          id: op.id,
                          status: op.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                        })
                      }
                      className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        op.status === 'ACTIVE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-red-100 text-red-700'
                      }`}
                    >
                      {op.status === 'ACTIVE' ? 'Actif (Suspendre)' : 'Suspendu (Activer)'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        toggleLiqBlock.mutate({
                          id: op.id,
                          blocked: !op.liquidityBlocked,
                        })
                      }
                      className={`inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                        op.liquidityBlocked
                          ? 'bg-amber-600 text-white'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      <ShieldBan className="h-3.5 w-3.5" />
                      {op.liquidityBlocked ? 'Liquidités bloquées' : 'Bloquer liquidités'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                  {op.liquidityAccounts.map((acc) => (
                    <div key={acc.id} className="p-2.5 rounded-xl bg-slate-50 text-xs">
                      <div className="text-slate-500 truncate">
                        {acc.paymentMethod.name}
                      </div>
                      <div className="font-extrabold text-[#0a2558]">
                        {formatMoneyDisplay(
                          acc.availableBalanceMinor,
                          acc.currency.decimals,
                          acc.currency.symbol,
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </AppShell>
  );
}
