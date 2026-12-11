'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { apiFetch, getExportCsvUrl } from '@/lib/api';

export default function OwnerReportsPage() {
  const { data: logs = [], isLoading } = useQuery({
    queryKey: ['owner-audit-logs'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          action: string;
          entityType: string;
          entityId: string;
          reason: string | null;
          createdAt: string;
          actor?: { firstName: string; lastName: string; role: string } | null;
        }>
      >('/audit-logs?limit=100'),
  });

  return (
    <AppShell requiredRole="OWNER" title="Rapports & Journal d'audit" showBackToHome>
      <div className="space-y-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0a2558]">
              Export contrôlé des transferts
            </h2>
            <p className="text-xs text-slate-500">
              Téléchargez le rapport complet au format CSV (compatible Excel).
            </p>
          </div>
          <a
            href={getExportCsvUrl()}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#0a2558] text-white text-xs font-bold hover:bg-[#153b82] w-full sm:w-auto"
          >
            <Download className="h-4 w-4" />
            Exporter CSV (Transferts)
          </a>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <div className="px-4 sm:px-5 py-3.5 border-b border-slate-100 font-bold text-sm text-[#0a2558]">
            Journal d&apos;audit inaltérable (100 derniers événements)
          </div>
          {isLoading ? (
            <div className="p-6 text-sm text-slate-500">Chargement...</div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="md:hidden divide-y divide-slate-100">
                {logs.map((l) => (
                  <div key={l.id} className="p-4 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        {l.actor ? `${l.actor.firstName} ${l.actor.lastName}` : 'Système'}
                      </span>
                      <span className="text-[11px] text-slate-400">
                        {new Date(l.createdAt).toLocaleString('fr-FR')}
                      </span>
                    </div>
                    <div className="font-mono font-bold text-[#0a2558] break-all">
                      {l.action}
                    </div>
                    <div className="text-slate-500">
                      {l.entityType}
                      {l.reason ? ` — ${l.reason}` : ''}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="p-3.5">Horodatage</th>
                      <th className="p-3.5">Acteur</th>
                      <th className="p-3.5">Action</th>
                      <th className="p-3.5">Entité</th>
                      <th className="p-3.5">Motif</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((l) => (
                      <tr key={l.id}>
                        <td className="p-3.5 text-slate-500">
                          {new Date(l.createdAt).toLocaleString('fr-FR')}
                        </td>
                        <td className="p-3.5 font-semibold">
                          {l.actor ? `${l.actor.firstName} ${l.actor.lastName}` : 'Système'}
                        </td>
                        <td className="p-3.5 font-mono font-bold text-[#0a2558]">
                          {l.action}
                        </td>
                        <td className="p-3.5">{l.entityType}</td>
                        <td className="p-3.5 text-slate-500">{l.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </AppShell>
  );
}
