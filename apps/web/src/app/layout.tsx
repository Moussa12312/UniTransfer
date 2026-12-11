import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/providers';

export const metadata: Metadata = {
  title: 'UniTransfer — Plateforme internationale de transferts d’argent',
  description:
    'Supervision centralisée et gestion opérationnelle sécurisée des transferts internationaux et liquidités.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
