import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'UniTransfer — Transferts internationaux',
    short_name: 'UniTransfer',
    description:
      'Plateforme sécurisée de transferts d’argent internationaux et gestion des liquidités.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0a2558',
    theme_color: '#0a2558',
    icons: [
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };
}
