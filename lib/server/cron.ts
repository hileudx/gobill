import { getSetting, queryAll, queryExec, queryOne, saveSetting } from './db';
import { processWaQueue, queueReminder } from './wa';
import { routerOS, rosTrap } from './routeros';

const defs = [
  { key:'wa_queue', name:'Proses Antrean WA', desc:'Kirim antrean WA yang tertunda sesuai jadwal.', enabled:false, interval:5 },
  { key:'reminder_h1', name:'Reminder H-1', desc:'Antrekan reminder jatuh tempo besok.', enabled:false, interval:1440 },
  { key:'reminder_h0', name:'Reminder H-0', desc:'Antrekan reminder jatuh tempo hari ini.', enabled:false, interval:1440 },
  { key:'sync_koneksi', name:'Sinkron Koneksi', desc:'Sinkronkan status koneksi PPPoE dari MikroTik.', enabled:true, interval:5 },
  { key:'auto_isolir', name:'Auto Isolir', desc:'Isolir pelanggan menunggak melewati jatuh tempo.', enabled:false, interval:1440 },
];
const running = new Set<string>();
const startedAt = new Date().toISOString().replace('T',' ').slice(0,19);
let scheduler: ReturnType<typeof setInterval> | undefined;

async function config(def: typeof defs[number]) {
  const enabledValue = await getSetting(`cron_${def.key}_enabled`,'');
  const intervalValue = Number(await getSetting(`cron_${def.key}_interval_min`,''));
  return {
    enabled: enabledValue ? enabledValue === '1' : def.enabled,
    intervalMin: intervalValue >= 1 ? intervalValue : def.interval,
    lastRun: await getSetting(`cron_${def.key}_last_run`,''),
    lastResult: (await getSetting(`cron_${def.key}_last_result`,'')).slice(0,500),
    lastStatus: await getSetting(`cron_${def.key}_last_status`,''),
  };
}
async function setLast(key: string,status: string,result: string) {
  const now = new Date().toLocaleString('sv-SE',{timeZone:'Asia/Jakarta'});
  await saveSetting(`cron_${key}_last_run`,now);
  await saveSetting(`cron_${key}_last_status`,status);
  await saveSetting(`cron_${key}_last_result`,result.slice(0,500));
}

async function syncConnections() {
  const routers = await queryAll('SELECT * FROM routers ORDER BY lokasi_site ASC');
  let updated=0;
  for (const router of routers) {
    const client = routerOS(router,5000);
    if (!await client.connect()) {
      await queryExec("UPDATE routers SET status='offline',last_check=datetime('now','localtime') WHERE id=?",[router.id]);
      continue;
    }
    try {
      const active = await client.comm('/ppp/active/print');
      const trap = rosTrap(active);
      if (trap) continue;
      const seen = new Set<string>();
      for (const session of active) {
        const username = String(session.name || '');
        if (!username) continue;
        seen.add(username);
        await queryExec("UPDATE customers SET status_koneksi='online',ip=?,last_seen=datetime('now','localtime') WHERE pppoe_username=? AND router_id=?",[session.address || '',username,router.id]);
        updated++;
      }
      const live = await queryAll("SELECT pppoe_username FROM customers WHERE router_id=? AND status_koneksi='online'",[router.id]);
      for (const customer of live) {
        const username = String(customer.pppoe_username || '');
        if (username && !seen.has(username)) {
          await queryExec("UPDATE customers SET status_koneksi='offline' WHERE pppoe_username=? AND router_id=?",[username,router.id]);
          updated++;
        }
      }
      await queryExec("UPDATE routers SET status='online',last_check=datetime('now','localtime') WHERE id=?",[router.id]);
    } catch (e) { console.error('[cron sync]',e); }
    finally { client.disconnect(); }
  }
  return { message:`Sinkronisasi selesai: ${updated} sesi aktif diperbarui.`, updated };
}

async function autoIsolir() {
  const customers = await queryAll("SELECT c.id,c.pppoe_username,c.router_id,c.nama_pelanggan FROM customers c WHERE c.status='aktif' AND EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)<date('now','localtime'))");
  let count=0, failed=0;
  for (const customer of customers) {
    const router = await queryOne('SELECT * FROM routers WHERE id=?',[customer.router_id]);
    if (!router || !customer.router_id || !customer.pppoe_username) { failed++; continue; }
    const client = routerOS(router,5000);
    if (!await client.connect()) { failed++; continue; }
    try {
      const secrets = await client.comm('/ppp/secret/print',{ '?name':String(customer.pppoe_username) },['?name']);
      const secret = secrets.find(r => r.name === customer.pppoe_username);
      if (!secret?.['.id'] || rosTrap(secrets)) { failed++; continue; }
      const disable = await client.talk(['/ppp/secret/set',`=.id=${secret['.id']}`,'=disabled=yes']);
      if (rosTrap(disable)) { failed++; continue; }
      const active = await client.comm('/ppp/active/print',{ '?name':String(customer.pppoe_username) },['?name']);
      for (const session of active) if (session.name === customer.pppoe_username && session['.id']) await client.talk(['/ppp/active/remove',`=.id=${session['.id']}`]);
      await queryExec("UPDATE customers SET status='isolir' WHERE id=?",[customer.id]);
      count++;
    } catch (e) { failed++; console.error('[cron auto-isolir]',e); }
    finally { client.disconnect(); }
  }
  return { message:`Auto-isolir: ${count} pelanggan diisolir.${failed ? ` ${failed} pelanggan gagal/lewati.` : ''}`,count,failed };
}

export async function runCronJob(key: string) {
  if (running.has(key)) throw new Error('Job sedang berjalan.');
  if (!defs.some(d => d.key === key)) throw new Error('Job tidak ditemukan.');
  running.add(key);
  try {
    let out: any;
    if (key === 'wa_queue') out = await processWaQueue(false);
    else if (key === 'reminder_h1') out = await queueReminder(1,'');
    else if (key === 'reminder_h0') out = await queueReminder(0,'');
    else if (key === 'sync_koneksi') out = await syncConnections();
    else if (key === 'auto_isolir') out = await autoIsolir();
    const message = String(out?.message || 'Job selesai.');
    await setLast(key,out?.success === false ? 'error':'ok',message);
    return out || {message};
  } catch (e: any) {
    await setLast(key,'error',e?.message || String(e));
    throw e;
  } finally { running.delete(key); }
}

export async function getCronData() {
  const configs: Record<string,any> = {};
  const jobs = [];
  for (const def of defs) {
    const cfg = await config(def);
    configs[def.key] = cfg;
    jobs.push({ key:def.key,name:def.name,desc:def.desc,enabled:cfg.enabled,interval:cfg.intervalMin,lastStatus:cfg.lastStatus,lastResult:cfg.lastResult,lastRun:cfg.lastRun,running:running.has(def.key),nextRun:cfg.enabled?`tiap ${cfg.intervalMin} mnt`:'' });
  }
  return { success:true,jobs,config:configs,state:{startedAt,running:Object.fromEntries(defs.map(d=>[d.key,running.has(d.key)]))} };
}

export async function saveCronSettings(body: Record<string,any>) {
  for (const def of defs) {
    const ek=`cron_${def.key}_enabled`, ik=`cron_${def.key}_interval_min`;
    if (Object.hasOwn(body,ek)) await saveSetting(ek,body[ek] === true || body[ek] === 1 || body[ek] === '1' ? '1':'0');
    if (Object.hasOwn(body,ik)) await saveSetting(ik,String(Math.max(1,Math.trunc(Number(body[ik]) || 1))));
  }
}

export function startCronScheduler() {
  if (scheduler) return;
  scheduler = setInterval(async () => {
    for (const def of defs) {
      try {
        const cfg = await config(def);
        if (!cfg.enabled || running.has(def.key)) continue;
        const last = Date.parse(cfg.lastRun.replace(' ','T') + '+07:00');
        if (!cfg.lastRun || !Number.isFinite(last) || Date.now()-last >= cfg.intervalMin*60000) {
          void runCronJob(def.key).catch(e => console.error('[cron]',def.key,e));
        }
      } catch (e) { console.error('[cron scheduler]',e); }
    }
  },30000);
  scheduler.unref?.();
}
