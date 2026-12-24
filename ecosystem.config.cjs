// Konfigurasi PM2 untuk produksi: pm2 start ecosystem.config.cjs
// Secret TIDAK ditulis di sini — file .env dibaca otomatis oleh
// scripts/start-standalone.mjs. cwd mengikuti lokasi file ini, jadi
// repo boleh diletakkan di folder mana pun di server.
module.exports = {
  apps: [
    {
      name: 'gobill',
      script: 'scripts/start-standalone.mjs',
      cwd: __dirname,
      // WAJIB 1 instance, jangan cluster: rate-limit login dan lock
      // remote modem masih in-memory per proses (lihat README,
      // "Batasan deployment").
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: 3000,
      },
    },
  ],
};
