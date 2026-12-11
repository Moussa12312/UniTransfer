'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';

export default function OwnerActivitiesPage() {
  const { data: activities = [], isLoading } = useQuery({
    queryKey: ['owner-operator-activities'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          action: string;
          entityType: string;
          entityId: string;
          reason: string | null;
          createdAt: string;
          actor?: {
            firstName: string;
            lastName: string;
            operatorCode: string | null;
            country?: { name: string } | null;
            agency?: { name: string } | null;
          } | null;
        }>
      >('/operators/activities?limit=100'),
  });

  return (
    <AppShell requiredRole="OWNER" title="Activités des opérateurs" showBackToHome>
      {isLoading ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
          Chargement des activités...
        </div>
      ) : activities.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 text-sm text-slate-500">
          Aucune activité opérateur enregistrée.
        </div>
      ) : (
        <>
          {/* Vue Cartes Mobile */}
          <div className="md:hidden space-y-2.5">
            {activities.map((a) => (
              <div
                key={a.id}
                className="bg-white rounded-2xl border border-slate-200 p-4 space-y-1.5 shadow-xs text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    {a.actor ? `${a.actor.firstName} ${a.actor.lastName}` : '—'}
                  </span>
                  <span className="text-[11px] text-slate-400">
                    {new Date(a.createdAt).toLocaleString('fr-FR')}
                  </span>
                </div>
                <div className="font-mono font-bold text-[#0a2558] break-all">
                  {a.action}
                </div>
                <div className="text-slate-500">
                  {a.actor?.country?.name} • {a.actor?.agency?.name} • {a.entityType}
                </div>
              </div>
            ))}
          </div>

          {/* Vue Tableau Desktop */}
          <div className="hidden md:block bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="p-3.5">Date & Heure</th>
                  <th className="p-3.5">Opérateur</th>
                  <th className="p-3.5">Pays / Agence</th>
                  <th className="p-3.5">Action</th>
                  <th className="p-3.5">Objet</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {activities.map((a) => (
                  <tr key={a.id}>
                    <td className="p-3.5 text-slate-500">
                      {new Date(a.createdAt).toLocaleString('fr-FR')}
                    </td>
                    <td className="p-3.5 font-bold text-slate-900">
                      {a.actor ? `${a.actor.firstName} ${a.actor.lastName}` : '—'}
                    </td>
                    <td className="p-3.5 text-slate-600">
                      {a.actor?.country?.name} • {a.actor?.agency?.name}
                    </td>
                    <td className="p-3.5 font-mono font-semibold text-[#0a2558]">
                      {a.action}
                    </td>
                    <td className="p-3.5 text-slate-600">
                      {a.entityType} ({a.entityId.slice(0, 8)}…)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </AppShell>
  );
}
