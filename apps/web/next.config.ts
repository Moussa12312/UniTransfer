import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['@unitransfer/shared'],
  reactStrictMode: true,
};

export default nextConfig;
