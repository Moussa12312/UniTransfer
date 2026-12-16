import type { NextConfig } from 'next';

const INTERNAL_API_URL =
  process.env.INTERNAL_API_URL || 'http://127.0.0.1:4000';

const IS_PROD = process.env.NODE_ENV === 'production';

// Re-Audit N14 : durcir CSP en production (suppression de unsafe-eval et restriction connect-src)
const CSP_HEADER = [
  "default-src 'self'",
  IS_PROD
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const nextConfig: NextConfig = {
  transpilePackages: ['@unitransfer/shared'],
  reactStrictMode: true,
  experimental: {
    proxyTimeout: 60_000,
  },
  allowedDevOrigins: [
    '*.ngrok-free.dev',
    '*.ngrok-free.app',
    '*.ngrok.io',
    'localhost',
    '127.0.0.1',
  ],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: CSP_HEADER },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
        ],
      },
    ];
  },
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
