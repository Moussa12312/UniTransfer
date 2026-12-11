'use client';

import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Laptop, LogOut } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { useAuth } from '@/components/providers';
import { ApiError, apiFetch } from '@/lib/api';

export default function OperatorProfilePage() {
  const { user, refreshUser } = useAuth();
  const qc = useQueryClient();
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const { data: sessions = [] } = useQuery({
    queryKey: ['my-sessions'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          deviceLabel: string | null;
          ipAddress: string | null;
          lastActivityAt: string;
          isCurrent: boolean;
        }>
      >('/auth/sessions'),
  });

  const updateProfile = useMutation({
    mutationFn: () =>
      apiFetch('/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ phone }),
      }),
    onSuccess: () => void refreshUser(),
  });

  const changePassword = useMutation({
    mutationFn: () =>
      apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      }),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      void qc.invalidateQueries({ queryKey: ['my-sessions'] });
    },
  });

  const revokeOthers = useMutation({
    mutationFn: () => apiFetch('/auth/sessions/revoke-others', { method: 'POST' }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['my-sessions'] }),
  });

  return (
    <AppShell requiredRole="OPERATOR" title="Mon compte & Sécurité" showBackToHome>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <h2 className="text-base font-bold text-[#0a2558]">
            Identité & Affectation (lecture seule)
          </h2>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl">
            <div>
              <dt className="text-slate-500">Code opérateur</dt>
              <dd className="font-mono font-bold text-slate-900">
                {user?.operatorCode || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Rôle</dt>
              <dd className="font-bold text-slate-900">Opérateur</dd>
            </div>
            <div>
              <dt className="text-slate-500">Pays</dt>
              <dd className="font-bold text-slate-900">{user?.country?.name || '—'}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Agence</dt>
              <dd className="font-bold text-slate-900">{user?.agency?.name || '—'}</dd>
            </div>
          </dl>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              updateProfile.mutate();
            }}
            className="space-y-3"
          >
            <label className="block text-xs font-bold text-slate-700">
              Téléphone personnel
            </label>
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#0a2558] text-white text-xs font-bold cursor-pointer"
            >
              Enregistrer mes coordonnées
            </button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              changePassword.mutate();
            }}
            className="pt-4 border-t border-slate-100 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-[#0a2558]">
              <KeyRound className="h-4 w-4" />
              Changer mon mot de passe
            </div>
            {changePassword.error && (
              <div className="p-2.5 rounded-lg bg-red-50 text-xs text-red-700">
                {(changePassword.error as ApiError).message}
              </div>
            )}
            {changePassword.isSuccess && (
              <div className="p-2.5 rounded-lg bg-emerald-50 text-xs text-emerald-700">
                Mot de passe mis à jour. Les autres sessions ont été déconnectées.
              </div>
            )}
            <input
              type="password"
              required
              placeholder="Mot de passe actuel"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              type="password"
              required
              minLength={10}
              placeholder="Nouveau mot de passe (10 caractères min.)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#1d64f2] text-white text-xs font-bold cursor-pointer"
            >
              Mettre à jour le mot de passe
            </button>
          </form>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 h-fit">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold text-[#0a2558] flex items-center gap-2">
              <Laptop className="h-5 w-5" />
              Sessions actives ({sessions.length})
            </h2>
            <button
              type="button"
              onClick={() => revokeOthers.mutate()}
              className="inline-flex items-center gap-1 text-xs font-bold text-red-600 hover:underline cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Déconnecter les autres appareils
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {sessions.map((s) => (
              <div key={s.id} className="py-3 flex items-center justify-between text-xs">
                <div>
                  <div className="font-bold text-slate-800">
                    {s.deviceLabel || 'Appareil'} {s.isCurrent ? '(Session actuelle)' : ''}
                  </div>
                  <div className="text-slate-500">
                    IP : {s.ipAddress || '—'} • Activité :{' '}
                    {new Date(s.lastActivityAt).toLocaleString('fr-FR')}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
