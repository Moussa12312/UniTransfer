import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'UniTransfer — Transferts internationaux',
    short_name: 'UniTransfer',
    description:
      'Plateforme sécurisée de transferts d’argent internationaux et gestion des liquidités.',
    start_url: '/',
    display: 'standalone',
    background_color: '#f3f6fb',
    theme_color: '#0a2558',
    icons: [
      {
        src: '/logo-unitransfer.svg',
        sizes: 'any',
        type: 'image/svg+xml',
        purpose: 'any',
      },
    ],
  };
}
