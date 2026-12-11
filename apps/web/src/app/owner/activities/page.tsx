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
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto shadow-xs">
        {isLoading ? (
          <div className="p-6 text-sm text-slate-500">Chargement des activités...</div>
        ) : activities.length === 0 ? (
          <div className="p-6 text-sm text-slate-500">Aucune activité opérateur enregistrée.</div>
        ) : (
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
        )}
      </div>
    </AppShell>
  );
}
