'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Lock, Mail, ShieldCheck } from 'lucide-react';
import { UniTransferLogo } from '@/components/UniTransferLogo';
import { useAuth } from '@/components/providers';
import { ApiError } from '@/lib/api';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(
        email,
        password,
        mfaRequired ? mfaCode.trim() : undefined,
      );
      router.replace(
        user.role === 'SUPER_ADMIN'
          ? '/superadmin'
          : user.role === 'OWNER'
            ? '/owner'
            : '/operator',
      );
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'MFA_REQUIRED' || err.code === 'MFA_INVALID') {
          setMfaRequired(true);
        }
        setError(err.message);
      } else {
        setError('Impossible de contacter le serveur UniTransfer.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0a2558] via-[#13387d] to-[#1d64f2] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden">
        <div className="bg-[#0a2558] text-white px-8 py-7 text-center">
          <div className="mx-auto flex items-center justify-center mb-3">
            <UniTransferLogo size={64} className="drop-shadow-lg" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">UniTransfer</h1>
          <p className="text-xs text-blue-200 mt-1">
            Plus proche, plus rapide, plus simple
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-8 space-y-5">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              Connexion sécurisée
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Accédez à votre espace Super Admin, Propriétaire ou Opérateur.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="email"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Adresse e-mail
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ex: ousmane@unitransfer.local"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d64f2] focus:border-transparent"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="password"
              className="block text-xs font-semibold text-slate-700 mb-1.5"
            >
              Mot de passe
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#1d64f2] focus:border-transparent"
              />
            </div>
          </div>

          {mfaRequired && (
            <div>
              <label
                htmlFor="mfaCode"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Code de vérification MFA (6 chiffres)
              </label>
              <div className="relative">
                <KeyRound className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="mfaCode"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoFocus
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-blue-400 bg-blue-50/40 font-mono tracking-widest text-sm focus:outline-none focus:ring-2 focus:ring-[#1d64f2] focus:border-transparent"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-[#0a2558] to-[#1d64f2] text-white font-semibold text-sm shadow-md hover:opacity-95 disabled:opacity-60 transition cursor-pointer"
          >
            {submitting ? 'Authentification...' : 'Se connecter'}
          </button>

          <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-xs text-slate-500">
            <ShieldCheck className="h-4 w-4 text-[#0a2558] shrink-0" />
            <span>Connexions et opérations financières intégralement auditées.</span>
          </div>
        </form>
      </div>
    </div>
  );
}
