// @ts-nocheck
import { initDb, q, q1, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import WaSettingsForm from './WaSettingsForm';
import { waGatewayMode, waGatewayStatus } from "@/lib/server/services";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
export const metadata={title:'Pengaturan WA'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const cfg={ enabled:String(await getSetting('wa_enabled','0'))==='1', mode:await waGatewayMode(), url:await getSetting('wa_api_url','http://127.0.0.1:3000'), token:await getSetting('wa_api_token',''), device:await getSetting('wa_device_id',''), delay:Number(await getSetting('wa_delay_detik','15')), jitter:Number(await getSetting('wa_jitter_detik','10')), maxrun:Number(await getSetting('wa_max_per_run','20')), mulai:await getSetting('wa_jam_mulai','07:00'), selesai:await getSetting('wa_jam_selesai','21:00'), public_base:await getSetting('wa_public_base',''), img:String(await getSetting('wa_kwitansi_image','1'))==='1' };
 const pendingQ=Number((await q1("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'"))?.c ?? 0);
 const gateway=await waGatewayStatus();
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Pengaturan WhatsApp</h1><p className="text-sm text-muted-foreground">Gateway Baileys (bawaan) atau GOWA eksternal.</p></div>
 <Card><CardHeader><CardTitle>Status Gateway</CardTitle><CardDescription>Mode: {gateway.mode||cfg.mode}</CardDescription></CardHeader><CardContent><div className="flex flex-wrap items-center gap-2">{gateway.ok?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}<span className="text-sm text-muted-foreground">{gateway.message}</span><Badge variant="outline">{pendingQ} antrean pending</Badge></div></CardContent></Card>
 <WaSettingsForm cfg={cfg}/></div>); }
