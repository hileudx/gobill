import { getSetting, queryAll, queryExec, queryOne, saveSetting } from './db';
import { processWaQueue } from './wa';
import { nowJakarta, todayJakarta } from './time';
import { routerOS, rosTrap } from './routeros';
import {
  acquireLease, releaseLease, leaseActive,
  applyPppoeEnsure, enqueueSyncJob, processSyncJobs, getSyncJobsSummary,
} from './sync';

const defs = [
  { key:'wa_queue', name:'Proses Antrean WA', desc:'Kirim antrean WA yang tertunda sesuai jadwal.', enabled:false, interval:5 },
  { key:'sync_jobs', name:'Sinkronisasi MikroTik', desc:'Retry outbox sinkronisasi DB ke MikroTik (aktivasi/isolir/voucher yang gagal).', enabled:true, interval:5 },
  { key:'sync_koneksi', name:'Sinkron Koneksi', desc:'Sinkronkan status koneksi PPPoE dari MikroTik.', enabled:true, interval:5 },
  { key:'auto_isolir', name:'Auto Isolir', desc:'Isolir pelanggan menunggak melewati jatuh tempo.', enabled:false, interval:1440 },
];
const running = new Set<string>();
const startedAt = nowJakarta();
let scheduler: ReturnType<typeof setInterval> | undefined;

// Interval dibatasi 1-10080 menit (maks 7 hari); auto_isolir minimal
// 60 menit agar tidak mengisolir berulang terlalu agresif.
function clampInterval(key: string, raw: any, fallback: number) {
  const min = key === 'auto_isolir' ? 60 : 1;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return Math.max(min, Math.min(10080, fallback));
  return Math.max(min, Math.min(10080, Math.trunc(n)));
}

async function config(def: typeof defs[number]) {
  const enabledValue = await getSetting(`cron_${def.key}_enabled`,'');
  const intervalValue = await getSetting(`cron_${def.key}_interval_min`,'');
  return {
    enabled: enabledValue ? enabledValue === '1' : def.enabled,
    intervalMin: clampInterval(def.key, intervalValue, def.interval),
    lastRun: await getSetting(`cron_${def.key}_last_run`,''),
    lastResult: (await getSetting(`cron_${def.key}_last_result`,'')).slice(0,500),
    lastStatus: await getSetting(`cron_${def.key}_last_status`,''),
  };
}
async function setLast(key: string,status: string,result: string) {
  const now = nowJakarta();
  await saveSetting(`cron_${key}_last_run`,now);
  await saveSetting(`cron_${key}_last_status`,status);
  await saveSetting(`cron_${key}_last_result`,result.slice(0,500));
}

async function syncConnections() {
  const routers = await queryAll('SELECT * FROM routers ORDER BY lokasi_site ASC');
  let updated=0;
  for (const router of routers) {
    let client;
    try { client = routerOS(router,5000); }
    catch (e) { console.error('[cron sync] router', router.id, e); continue; }
    if (!await client.connect()) {
      await queryExec("UPDATE routers SET status='offline',last_check=? WHERE id=?",[nowJakarta(),router.id]);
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
        await queryExec("UPDATE customers SET status_koneksi='online',ip=?,last_seen=? WHERE pppoe_username=? AND router_id=?",[session.address || '',nowJakarta(),username,router.id]);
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
      await queryExec("UPDATE routers SET status='online',last_check=? WHERE id=?",[nowJakarta(),router.id]);
    } catch (e) { console.error('[cron sync]',e); }
    finally { client.disconnect(); }
  }
  return { message:`Sinkronisasi selesai: ${updated} sesi aktif diperbarui.`, updated };
}

async function autoIsolir() {
  // Jatuh tempo dinilai terhadap hari ini Asia/Jakarta yang dihitung di
  // aplikasi (parameter), bukan date('now','localtime') server/DB.
  const today = todayJakarta();
  const customers = await queryAll("SELECT c.id,c.pppoe_username,c.router_id,c.nama_pelanggan FROM customers c WHERE c.status='aktif' AND EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)<?)", [today]);
  let count=0, failed=0, queued=0;
  for (const customer of customers) {
    if (!customer.router_id || !customer.pppoe_username) { failed++; continue; }
    // Klaim kondisional + recheck tunggakan dalam satu UPDATE (T5): bila
    // pelanggan baru saja lunas setelah snapshot di atas, EXISTS gagal dan
    // pelanggan TIDAK diisolir. Status DB menjadi 'isolir' lebih dulu
    // sebagai keadaan yang diinginkan; kegagalan MikroTik masuk outbox.
    const claim = await queryExec(
      `UPDATE customers SET status='isolir' WHERE id=? AND status='aktif'
       AND EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=customers.id
                   AND i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)<?)`,
      [customer.id, today],
    );
    if (!claim.changes) continue;
    const result = await applyPppoeEnsure(Number(customer.id));
    if (result.ok) count++;
    else {
      queued++;
      await enqueueSyncJob('pppoe_ensure', { customer_id: Number(customer.id) }, {
        customerId: Number(customer.id), routerId: Number(customer.router_id),
        dedupKey: `pppoe_ensure:${customer.id}`,
      }).catch(e => console.error('[cron auto-isolir] enqueue gagal', e));
    }
  }
  return { message:`Auto-isolir: ${count} pelanggan diisolir.${queued ? ` ${queued} menunggu sinkronisasi MikroTik (outbox).` : ''}${failed ? ` ${failed} pelanggan gagal/lewati (router/username kosong).` : ''}`,count,failed,queued };
}

export async function runCronJob(key: string) {
  if (!defs.some(d => d.key === key)) throw new Error('Job tidak ditemukan.');
  if (running.has(key)) throw new Error('Job sedang berjalan.');
  // Lease DB (T8): dua instance tidak menjalankan job yang sama bersamaan.
  // TTL cukup longgar untuk job terlama (antrean WA dengan delay antar pesan).
  const ttlMs = key === 'wa_queue' ? 35 * 60 * 1000 : 15 * 60 * 1000;
  const token = await acquireLease(`cron:${key}`, ttlMs);
  if (!token) throw new Error('Job sedang berjalan.');
  running.add(key);
  try {
    // last_run ditulis saat mulai (bukan setelah selesai) agar scheduler
    // instance lain tidak memicu job yang sama selama job ini berjalan.
    await setLast(key, 'running', 'Job dimulai.');
    let out: any;
    if (key === 'wa_queue') out = await processWaQueue(false);
    else if (key === 'sync_jobs') out = await processSyncJobs();
    else if (key === 'sync_koneksi') out = await syncConnections();
    else if (key === 'auto_isolir') out = await autoIsolir();
    const message = String(out?.message || 'Job selesai.');
    await setLast(key,out?.success === false ? 'error':'ok',message);
    return out || {message};
  } catch (e: any) {
    await setLast(key,'error',e?.message || String(e));
    throw e;
  } finally {
    running.delete(key);
    await releaseLease(`cron:${key}`, token);
  }
}

export async function getCronData() {
  const configs: Record<string,any> = {};
  const jobs = [];
  for (const def of defs) {
    const cfg = await config(def);
    configs[def.key] = cfg;
    const isRunning = running.has(def.key) || await leaseActive(`cron:${def.key}`);
    jobs.push({ key:def.key,name:def.name,desc:def.desc,enabled:cfg.enabled,interval:cfg.intervalMin,lastStatus:cfg.lastStatus,lastResult:cfg.lastResult,lastRun:cfg.lastRun,running:isRunning,nextRun:cfg.enabled?`tiap ${cfg.intervalMin} mnt`:'' });
  }
  const syncJobs = await getSyncJobsSummary();
  return { success:true,jobs,config:configs,syncJobs,state:{startedAt,running:Object.fromEntries(jobs.map(j=>[j.key,j.running]))} };
}

export async function saveCronSettings(body: Record<string,any>) {
  for (const def of defs) {
    const ek=`cron_${def.key}_enabled`, ik=`cron_${def.key}_interval_min`;
    if (Object.hasOwn(body,ek)) await saveSetting(ek,body[ek] === true || body[ek] === 1 || body[ek] === '1' ? '1':'0');
    if (Object.hasOwn(body,ik)) await saveSetting(ik,String(clampInterval(def.key, body[ik], def.interval)));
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
