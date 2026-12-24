import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: ['@libsql/client', 'pg', 'bcryptjs', 'sharp'],
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
  // Header keamanan global (S7). CSP sengaja konservatif: hanya membatasi
  // framing/base/object/form, tanpa script-src ketat agar tidak memecah
  // Next.js. Tanpa HSTS: deployment bisa di belakang HTTP lokal/tunnel.
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
      ],
    }];
  },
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
