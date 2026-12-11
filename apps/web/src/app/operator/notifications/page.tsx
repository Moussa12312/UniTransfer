'use client';

import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { PushToggleCard } from '@/components/PushToggleCard';
import { apiFetch } from '@/lib/api';

export default function OperatorNotificationsPage() {
  const qc = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['operator-notifications'],
    queryFn: () =>
      apiFetch<{
        unreadCount: number;
        items: Array<{
          id: string;
          title: string;
          message: string;
          category: string;
          severity: string;
          readAt?: string | null;
          createdAt: string;
        }>;
      }>('/notifications?limit=60'),
  });

  const markAll = useMutation({
    mutationFn: () => apiFetch('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operator-notifications'] });
      void qc.invalidateQueries({ queryKey: ['notifications-badge'] });
      void qc.invalidateQueries({ queryKey: ['operator-home-summary'] });
    },
  });

  const markOne = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/notifications/${id}/read`, { method: 'PATCH' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['operator-notifications'] });
      void qc.invalidateQueries({ queryKey: ['notifications-badge'] });
    },
  });

  return (
    <AppShell requiredRole="OPERATOR" title="Notifications" showBackToHome>
      <div className="space-y-4">
        <PushToggleCard />
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-[#0a2558]">
            <Bell className="h-5 w-5" />
            Centre de notifications ({data?.unreadCount ?? 0} non lue(s))
          </div>
          <button
            type="button"
            onClick={() => markAll.mutate()}
            disabled={!data?.unreadCount || markAll.isPending}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#1d64f2] hover:underline disabled:opacity-40 cursor-pointer"
          >
            <CheckCheck className="h-4 w-4" />
            Tout marquer comme lu
          </button>
        </div>

        {isLoading ? (
          <div className="p-6 text-sm text-slate-500">Chargement...</div>
        ) : (data?.items.length ?? 0) === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Aucune notification.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data?.items.map((n) => (
              <div
                key={n.id}
                onClick={() => !n.readAt && markOne.mutate(n.id)}
                className={`p-4 flex items-start justify-between gap-4 cursor-pointer ${
                  n.readAt ? 'bg-white' : 'bg-blue-50/50'
                }`}
              >
                <div>
                  <div className="text-sm font-bold text-slate-900">{n.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5">{n.message}</div>
                  <div className="text-[11px] text-slate-400 mt-1">
                    {n.category} • {new Date(n.createdAt).toLocaleString('fr-FR')}
                  </div>
                </div>
                {!n.readAt && (
                  <span className="h-2.5 w-2.5 rounded-full bg-[#1d64f2] shrink-0 mt-1.5" />
                )}
              </div>
            ))}
          </div>
        )}
        </div>
      </div>
    </AppShell>
  );
}
