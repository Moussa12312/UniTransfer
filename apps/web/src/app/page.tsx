'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/components/providers';

export default function RootPage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading) {
      if (!user) {
        router.replace('/login');
      } else {
        router.replace(
          user.role === 'SUPER_ADMIN'
            ? '/superadmin'
            : user.role === 'OWNER'
              ? '/owner'
              : '/operator',
        );
      }
    }
  }, [loading, user, router]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#f3f6fb]">
      <p className="text-sm font-medium text-slate-600">
        Redirection vers votre espace UniTransfer...
      </p>
    </div>
  );
}
