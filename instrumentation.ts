export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startCronScheduler } = await import('./lib/server/cron');
    startCronScheduler();
    // Matikan rule NAT remote orphan dari proses sebelumnya
    // (restart/crash saat sesi remote aktif). Fire-and-forget agar
    // router yang tidak terjangkau tidak menahan startup.
    void import('./lib/server/remote')
      .then(m => m.sweepRemoteNatOnStartup())
      .catch(() => {});
  }
}
