// @ts-nocheck
import { initDb, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import WaConnectClient from './WaConnectClient';
import { waGatewayMode, waGowaBase, waGatewayStatus } from "@/lib/server/services";
export const metadata={title:'Sambungkan WA'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const mode=await waGatewayMode(); const base=await waGowaBase(); const device=String(await getSetting('wa_device_id','')||'').trim();
 const gateway=await waGatewayStatus();
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Sambungkan WhatsApp</h1><p className="text-sm text-muted-foreground">Mode: {mode==='gowa'?'GOWA eksternal':'Baileys bawaan'} {mode==='gowa'&&base?`• ${base}`:''} {mode==='gowa'&&device?`• device ${device}`:''}</p></div>
 <WaConnectClient mode={mode} initial={gateway}/></div>); }
