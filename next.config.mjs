import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: ['@libsql/client', 'pg', 'bcryptjs', 'sharp'],
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  // URL lama WhatsApp -> halaman bertab /wa?tab=... (query lain, mis.
  // filter/pagination log, dipertahankan Next).
  async redirects() {
    return [
      { source: '/wa/settings', destination: '/wa?tab=pengaturan', permanent: false },
      { source: '/wa/connect', destination: '/wa?tab=sambungkan', permanent: false },
      { source: '/wa/templates', destination: '/wa?tab=template', permanent: false },
      { source: '/wa/logs', destination: '/wa?tab=log', permanent: false },
      // Fitur pengingat WA dihapus (2026-12-24): URL lama diarahkan ke halaman WA umum.
      { source: '/reminder', destination: '/wa', permanent: false },
    ];
  },
  webpack: (config) => {
    config.resolve.alias['@'] = __dirname;
    return config;
  },
};
export default nextConfig;
