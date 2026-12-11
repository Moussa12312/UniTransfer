'use client';

import React, { useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Send, Smartphone } from 'lucide-react';
import {
  getCurrentPushSubscription,
  isPushSupported,
  subscribeToWebPush,
  triggerTestPush,
} from '@/lib/pwa';

export function PushToggleCard() {
  const [supported, setSupported] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ok = isPushSupported();
    setSupported(ok);
    if (ok) {
      void getCurrentPushSubscription().then((sub) => {
        if (sub) setSubscribed(true);
      });
    }
  }, []);

  const handleEnable = async () => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await subscribeToWebPush();
      if (res.ok) {
        setSubscribed(true);
        setFeedback(
          'Notifications Push activées ! Vous recevrez les alertes même hors de l’application.',
        );
      } else {
        setError(res.reason || 'Impossible d’activer les notifications Push.');
      }
    } catch {
      setError('Erreur lors de l’abonnement aux notifications Push.');
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    setBusy(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await triggerTestPush();
      setFeedback(
        res.sent > 0
          ? `Notification Push de test envoyée vers ${res.sent} appareil(s).`
          : res.message || 'Aucun appareil abonné.',
      );
    } catch {
      setError('Erreur lors de l’envoi du test Push.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-gradient-to-r from-[#0a2558] to-[#153b82] text-white rounded-2xl p-4 sm:p-5 shadow-xs space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <BellRing className="h-5 w-5 text-blue-200" />
          </span>
          <div>
            <div className="text-sm font-bold flex items-center gap-2 flex-wrap">
              Notifications hors application (style WhatsApp)
              {subscribed && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/25 text-emerald-200 text-[11px]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Actives
                </span>
              )}
            </div>
            <p className="text-xs text-blue-100/90 mt-0.5">
              Recevez instantanément les nouveaux transferts, paiements et alertes de caisse sur votre écran verrouillé.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          {!subscribed ? (
            <button
              type="button"
              disabled={busy}
              onClick={handleEnable}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-white text-[#0a2558] text-xs font-extrabold hover:bg-blue-50 disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Activation...' : 'Activer les alertes Push'}
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={handleTest}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
            >
              <Send className="h-3.5 w-3.5" />
              {busy ? 'Envoi...' : 'Tester une notif Push'}
            </button>
          )}
        </div>
      </div>

      {!supported && (
        <div className="flex items-start gap-2 text-[11px] bg-white/10 rounded-xl p-2.5 text-blue-100">
          <Smartphone className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            Sur iPhone (iOS 16.4+), les notifications Push fonctionnent lorsque vous ouvrez UniTransfer depuis l&apos;icône ajoutée sur votre écran d&apos;accueil.
          </span>
        </div>
      )}

      {feedback && (
        <div className="text-xs bg-emerald-500/20 border border-emerald-400/30 text-emerald-100 rounded-xl px-3 py-2">
          {feedback}
        </div>
      )}

      {error && (
        <div className="text-xs bg-red-500/25 border border-red-300/40 text-red-100 rounded-xl px-3 py-2">
          {error}
        </div>
      )}
    </div>
  );
}
