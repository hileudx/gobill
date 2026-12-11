// @ts-nocheck - startup hooks for legacy GoBill services (cron, WA) — mode VPS (proses persisten)
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  const g = globalThis as any;
  if (g.__gobillBooted) return;
  g.__gobillBooted = true;
  try {
    const dbmod = await import('./lib/server/db');
    await dbmod.initDb();
    const svc = await import('./lib/server/services');
    const { getSetting } = dbmod;
    console.log('[GoBill] DB initialized');
    try { svc.startCronScheduler(); } catch (e) { console.error('[CRON] start error:', e.message); }
    try {
      if (await svc.waGatewayMode() === 'baileys' && String(await getSetting('wa_enabled', '0')) === '1') {
        const wb = await import('./lib/server/wa_baileys');
        wb.startBaileys().then((r: any) => console.log('[WA/Baileys]', r.message)).catch((e: any) => console.error('[WA/Baileys] start error:', e.message));
      }
    } catch (e) { console.error('[WA/Baileys] boot error:', (e as Error).message); }
  } catch (e) {
    console.error('[GoBill] instrumentation error:', (e as Error).message);
  }
}
