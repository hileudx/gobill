/** @type {import('next').NextConfig} */
const nextConfig = { serverExternalPackages: ['@whiskeysockets/baileys','pino','qrcode','node:sqlite','pg','pg-native'] };
export default nextConfig;
