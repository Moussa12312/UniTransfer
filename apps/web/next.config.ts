import type { NextConfig } from 'next';

const INTERNAL_API_URL =
  process.env.INTERNAL_API_URL || 'http://127.0.0.1:4000';

const nextConfig: NextConfig = {
  transpilePackages: ['@unitransfer/shared'],
  reactStrictMode: true,
  allowedDevOrigins: [
    '*.ngrok-free.dev',
    '*.ngrok-free.app',
    '*.ngrok.io',
    'localhost',
    '127.0.0.1',
  ],
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${INTERNAL_API_URL}/api/v1/:path*`,
      },
      {
        source: '/api/docs',
        destination: `${INTERNAL_API_URL}/api/docs`,
      },
      {
        source: '/api/docs/:path*',
        destination: `${INTERNAL_API_URL}/api/docs/:path*`,
      },
    ];
  },
};

export default nextConfig;
