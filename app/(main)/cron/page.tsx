// @ts-nocheck
import { initDb, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import CronClient from './CronClient';
import { cronJobDefs, cronGetConfig, cronState } from "@/lib/server/services";
export const metadata={title:'Cron / Scheduler'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const jobs=[]; for (const d of cronJobDefs()) { const cfg=await cronGetConfig(d.key,d); jobs.push({ key:d.key, name:d.name, desc:d.desc, enabled:cfg.enabled, interval:cfg.intervalMin, lastStatus:cfg.lastStatus||'', lastResult:cfg.lastResult||'', lastRun:cfg.lastRun||'', running:!!cronState.running[d.key], nextRun:cfg.enabled?('tiap '+cfg.intervalMin+' mnt'):'' }); }
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sistem</p><h1 className="text-xl font-semibold sm:text-2xl">Cron / Scheduler</h1><p className="text-sm text-muted-foreground">Scheduler aktif sejak {cronState.startedAt||'-'} — cek tiap 30 detik.</p></div>
 <CronClient jobs={jobs}/></div>); }
