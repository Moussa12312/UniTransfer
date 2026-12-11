'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ClipboardCheck } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { ApiError, apiFetch } from '@/lib/api';

export default function ValidateTicketPage() {
  const [code, setCode] = useState('');

  const validateMutation = useMutation({
    mutationFn: () =>
      apiFetch<{
        ticket: { code: string; status: string; expiresAt: string };
        transfer: {
          reference: string;
          beneficiary: { firstName: string; lastName: string; phone: string };
        };
        warning: string;
      }>('/transfers/tickets/validate', {
        method: 'POST',
        body: JSON.stringify({ code }),
      }),
  });

  return (
    <AppShell requiredRole="OPERATOR" title="Validation d'un ticket" showBackToHome>
      <div className="max-w-xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-xs space-y-5">
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
          <span>
            <strong>Règle de sécurité :</strong> la validation d&apos;un ticket confirme la présentation du bénéficiaire mais <strong>ne vaut jamais paiement</strong> et ne débite aucune caisse.
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            validateMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Code du ticket (ou scan QR)
            </label>
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="ex: TKT-XXXX-XXXX-XXXX"
              className="w-full rounded-xl border border-slate-300 px-4 py-3 font-mono text-sm uppercase focus:ring-2 focus:ring-orange-400 focus:outline-none"
            />
          </div>

          {validateMutation.error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">
              {(validateMutation.error as ApiError).message}
            </div>
          )}

          <button
            type="submit"
            disabled={!code.trim() || validateMutation.isPending}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#ff9f1a] to-[#eb6f05] text-white font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            <ClipboardCheck className="h-5 w-5" />
            {validateMutation.isPending
              ? 'Vérification...'
              : 'Valider la présentation du ticket'}
          </button>
        </form>

        {validateMutation.isSuccess && validateMutation.data && (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-800 font-bold text-sm">
              <CheckCircle2 className="h-5 w-5" />
              Ticket validé ({validateMutation.data.ticket.code})
            </div>
            <div className="text-xs text-slate-700 space-y-1">
              <div>
                Transfert lié :{' '}
                <strong className="font-mono">
                  {validateMutation.data.transfer.reference}
                </strong>
              </div>
              <div>
                Bénéficiaire :{' '}
                <strong>
                  {validateMutation.data.transfer.beneficiary.firstName}{' '}
                  {validateMutation.data.transfer.beneficiary.lastName}
                </strong>
              </div>
            </div>
            <p className="text-xs text-amber-800 font-medium">
              {validateMutation.data.warning}
            </p>
            <Link
              href="/operator/payouts"
              className="inline-block mt-1 px-4 py-2 rounded-xl bg-[#0a2558] text-white text-xs font-bold"
            >
              Aller vers Retrait / Paiement →
            </Link>
          </div>
        )}
      </div>
    </AppShell>
  );
}
