'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  LockOpen,
  Plus,
  ShieldBan,
  UserPlus,
} from 'lucide-react';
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

  // Mini-formulaire inline de creation d'agence si un pays n'a pas encore d'agence
  const [showNewAgency, setShowNewAgency] = useState(false);
  const [agCode, setAgCode] = useState('');
  const [agName, setAgName] = useState('');
  const [agCity, setAgCity] = useState('');

  // Action proprietaire : reinitialisation mot de passe operateur (Audit H4)
  const [resetTargetId, setResetTargetId] = useState<string | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [actionBanner, setActionBanner] = useState<string | null>(null);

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
          failedLoginAttempts?: number;
          lockedUntil?: string | null;
          mfaEnabled?: boolean;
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
      apiFetch<Array<{ id: string; code: string; name: string }>>('/config/countries'),
  });

  const { data: agencies = [] } = useQuery({
    queryKey: ['owner-agencies', countryId],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; city: string; countryId: string }>>(
        `/config/agencies${countryId ? `?countryId=${countryId}` : ''}`,
      ),
    enabled: Boolean(countryId),
  });

  const { data: methods = [] } = useQuery({
    queryKey: ['owner-methods', countryId],
    queryFn: () =>
      apiFetch<Array<{ id: string; name: string; currencyCode: string }>>(
        `/config/payment-methods${countryId ? `?countryId=${countryId}` : ''}`,
      ),
    enabled: Boolean(countryId),
  });

  const createAgencyInline = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string; name: string }>('/config/agencies', {
        method: 'POST',
        body: JSON.stringify({
          code: agCode,
          name: agName,
          city: agCity,
          countryId,
        }),
      }),
    onSuccess: (created) => {
      setAgCode('');
      setAgName('');
      setAgCity('');
      setShowNewAgency(false);
      setAgencyId(created.id);
      void qc.invalidateQueries({ queryKey: ['owner-agencies', countryId] });
      void qc.invalidateQueries({ queryKey: ['settings-agencies'] });
    },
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
      void qc.invalidateQueries({ queryKey: ['owner-summary'] });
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

  const unlockOp = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/operators/${id}/unlock`, {
        method: 'POST',
        body: JSON.stringify({
          reason: 'Déverrouillage manuel par le propriétaire',
        }),
      }),
    onSuccess: () => {
      setActionBanner('Compte opérateur déverrouillé et compteur réinitialisé.');
      void qc.invalidateQueries({ queryKey: ['owner-operators'] });
    },
  });

  const resetPwdOp = useMutation({
    mutationFn: (p: { id: string; newPassword: string }) =>
      apiFetch(`/operators/${p.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({
          newPassword: p.newPassword,
          reason: 'Réinitialisation mot de passe par le propriétaire',
        }),
      }),
    onSuccess: () => {
      setResetTargetId(null);
      setResetNewPwd('');
      setActionBanner('Mot de passe réinitialisé et sessions actives révoquées.');
      void qc.invalidateQueries({ queryKey: ['owner-operators'] });
    },
  });

  const selectedCountry = countries.find((c) => c.id === countryId);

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
            <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {(createOp.error as ApiError).message}
            </div>
          )}
          {createOp.isSuccess && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              Opérateur créé et comptes de caisse ouverts.
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              required
              placeholder="Prénom"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
            />
            <input
              required
              placeholder="Nom"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2.5 text-xs"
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
              setShowNewAgency(false);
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

          <div className="space-y-2">
            <div className="flex gap-2 items-center">
              <select
                required
                disabled={!countryId}
                value={agencyId}
                onChange={(e) => setAgencyId(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-50"
              >
                <option value="">
                  {!countryId
                    ? "Choisissez d'abord un pays..."
                    : agencies.length === 0
                      ? 'Aucune agence dans ce pays'
                      : 'Sélectionner une agence...'}
                </option>
                {agencies.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.city})
                  </option>
                ))}
              </select>
              {countryId && (
                <button
                  type="button"
                  onClick={() => setShowNewAgency((v) => !v)}
                  title="Créer une nouvelle agence dans ce pays"
                  className="px-2.5 py-2 rounded-xl bg-blue-50 text-[#1d64f2] border border-blue-200 hover:bg-blue-100 text-xs font-bold flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Agence
                </button>
              )}
            </div>

            {countryId && (showNewAgency || agencies.length === 0) && (
              <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#0a2558]">
                  <Building2 className="h-3.5 w-3.5" />
                  Nouvelle agence ({selectedCountry?.name})
                </div>
                {createAgencyInline.error && (
                  <div className="text-[11px] text-red-700">
                    {(createAgencyInline.error as ApiError).message}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  <input
                    placeholder={`Code (ex: ${selectedCountry?.code ?? 'AG'}-01)`}
                    value={agCode}
                    onChange={(e) => setAgCode(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs uppercase"
                  />
                  <input
                    placeholder="Ville (ex: Dakar)"
                    value={agCity}
                    onChange={(e) => setAgCity(e.target.value)}
                    className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs"
                  />
                </div>
                <input
                  placeholder="Nom de l'agence (ex: Agence Dakar Centre)"
                  value={agName}
                  onChange={(e) => setAgName(e.target.value)}
                  className="w-full rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-xs"
                />
                <button
                  type="button"
                  disabled={!agCode || !agName || !agCity || createAgencyInline.isPending}
                  onClick={() => createAgencyInline.mutate()}
                  className="w-full py-1.5 rounded-lg bg-[#1d64f2] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {createAgencyInline.isPending
                    ? 'Création...'
                    : "Créer et sélectionner l'agence"}
                </button>
              </div>
            )}
          </div>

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
            className="w-full py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            Créer et ouvrir les caisses
          </button>
        </form>

        <div className="lg:col-span-2 space-y-3">
          {actionBanner && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center justify-between">
              <span>{actionBanner}</span>
              <button
                type="button"
                onClick={() => setActionBanner(null)}
                className="font-bold text-emerald-700 cursor-pointer"
              >
                ×
              </button>
            </div>
          )}
          {(unlockOp.error || resetPwdOp.error) && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {((unlockOp.error || resetPwdOp.error) as ApiError).message}
            </div>
          )}
          {isLoading ? (
            <div className="p-6 text-sm text-slate-500">Chargement des opérateurs...</div>
          ) : (
            operators.map((op) => {
              const isLocked = Boolean(
                op.lockedUntil && new Date(op.lockedUntil) > new Date(),
              );
              return (
                <div
                  key={op.id}
                  className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div>
                      <div className="font-bold text-slate-900 flex items-center gap-2 flex-wrap">
                        <span>
                          {op.firstName} {op.lastName}{' '}
                          <span className="font-mono text-xs text-slate-500">
                            ({op.operatorCode})
                          </span>
                        </span>
                        {isLocked && (
                          <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 text-[10px] font-bold">
                            Verrouillé ({op.failedLoginAttempts ?? 0} échecs)
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500">
                        {op.email} • {op.country?.name} / {op.agency?.name}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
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
                      {(isLocked || (op.failedLoginAttempts ?? 0) > 0 || op.status === 'LOCKED') && (
                        <button
                          type="button"
                          onClick={() => unlockOp.mutate(op.id)}
                          disabled={unlockOp.isPending}
                          className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-blue-50 text-[#1d64f2] border border-blue-200 hover:bg-blue-100 cursor-pointer"
                        >
                          <LockOpen className="h-3.5 w-3.5" />
                          Déverrouiller
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setResetTargetId((prev) => (prev === op.id ? null : op.id));
                          setResetNewPwd('');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1 rounded-lg text-xs font-bold bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Réinitialiser MDP
                      </button>
                    </div>
                  </div>

                  {resetTargetId === op.id && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                      <input
                        type="password"
                        minLength={10}
                        value={resetNewPwd}
                        onChange={(e) => setResetNewPwd(e.target.value)}
                        placeholder="Nouveau mot de passe (10 caractères min.)"
                        className="flex-1 rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"
                      />
                      <button
                        type="button"
                        disabled={resetNewPwd.length < 10 || resetPwdOp.isPending}
                        onClick={() =>
                          resetPwdOp.mutate({ id: op.id, newPassword: resetNewPwd })
                        }
                        className="px-3.5 py-2 rounded-lg bg-[#0a2558] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                      >
                        Valider la réinitialisation
                      </button>
                    </div>
                  )}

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
              );
            })
          )}
        </div>
      </div>
    </AppShell>
  );
}
