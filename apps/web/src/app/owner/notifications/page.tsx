'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, CheckCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PushToggleCard } from '@/components/PushToggleCard';
import { apiFetch } from '@/lib/api';

export default function OwnerNotificationsPage() {
  const qc = useQueryClient();

  const { data } = useQuery({
    queryKey: ['owner-notifications'],
    queryFn: () =>
      apiFetch<{
        unreadCount: number;
        items: Array<{
          id: string;
          title: string;
          message: string;
          severity: string;
          readAt?: string | null;
          createdAt: string;
        }>;
      }>('/notifications?limit=80'),
  });

  const { data: liquidityRequests = [] } = useQuery({
    queryKey: ['owner-liquidity-disputes'],
    queryFn: () =>
      apiFetch<
        Array<{
          id: string;
          reference: string;
          status: string;
          disputes: Array<{
            id: string;
            reference: string;
            reason: string;
            status: string;
          }>;
        }>
      >('/liquidity/requests'),
  });

  const openDisputes = liquidityRequests.flatMap((r) =>
    r.disputes
      .filter((d) => d.status === 'OPEN' || d.status === 'UNDER_INVESTIGATION')
      .map((d) => ({ ...d, requestRef: r.reference })),
  );

  const markAll = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['owner-notifications'] });
      void qc.invalidateQueries({ queryKey: ['notifications-badge'] });
    },
  });

  const resolveDispute = useMutation({
    mutationFn: (p: { id: string; decision: 'CONFIRM' | 'CANCEL' }) =>
      apiFetch(`/liquidity/disputes/${p.id}/resolve`, {
        method: 'POST',
        body: JSON.stringify({
          decision: p.decision,
          resolutionNote: `Décision propriétaire : ${p.decision}`,
        }),
      }),
    onSuccess: () =>
      void qc.invalidateQueries({ queryKey: ['owner-liquidity-disputes'] }),
  });

  return (
    <AppShell requiredRole="OWNER" title="Notifications & Litiges" showBackToHome>
      <div className="space-y-6">
        <PushToggleCard />
        {openDisputes.length > 0 && (
          <section className="bg-amber-50 border border-amber-300 rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2 font-bold text-amber-900">
              <AlertTriangle className="h-5 w-5" />
              Litiges de liquidités en attente d&apos;arbitrage ({openDisputes.length})
            </div>
            {openDisputes.map((d) => (
              <div
                key={d.id}
                className="bg-white rounded-xl p-4 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs space-y-0.5">
                  <div className="font-mono font-bold text-slate-900">
                    {d.reference} (Demande {d.requestRef})
                  </div>
                  <div className="text-slate-600">{d.reason}</div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      resolveDispute.mutate({ id: d.id, decision: 'CONFIRM' })
                    }
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Confirmer transfert
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      resolveDispute.mutate({ id: d.id, decision: 'CANCEL' })
                    }
                    className="px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Annuler & libérer réserve
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

        <section className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2 font-bold text-[#0a2558]">
              <Bell className="h-5 w-5" />
              Alertes & Notifications ({data?.unreadCount ?? 0} non lues)
            </div>
            <button
              type="button"
              onClick={() => markAll.mutate()}
              className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d64f2] hover:underline cursor-pointer"
            >
              <CheckCheck className="h-4 w-4" />
              Tout marquer comme lu
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {(data?.items ?? []).map((n) => (
              <div
                key={n.id}
                className={`p-4 ${n.readAt ? 'bg-white' : 'bg-blue-50/40'}`}
              >
                <div className="text-sm font-bold text-slate-900">{n.title}</div>
                <div className="text-xs text-slate-600 mt-0.5">{n.message}</div>
                <div className="text-[11px] text-slate-400 mt-1">
                  {new Date(n.createdAt).toLocaleString('fr-FR')}
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
