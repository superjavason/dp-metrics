/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  experimental: {
    serverComponentsExternalPackages: ['better-sqlite3', 'pg'],
    instrumentationHook: true,
  },
};

module.exports = nextConfig;
