// @ts-nocheck
import { initDb, q, q1, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import WaTemplatesForm from './WaTemplatesForm';
import { waDefaultTpl } from "@/lib/server/helpers";
export const metadata={title:'Template WA'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const cfg={ tpl_tagihan:await getSetting('wa_tpl_tagihan','')||waDefaultTpl('wa_tpl_tagihan'), tpl_kwitansi:await getSetting('wa_tpl_kwitansi','')||waDefaultTpl('wa_tpl_kwitansi'), tpl_aktivasi:await getSetting('wa_tpl_aktivasi','')||waDefaultTpl('wa_tpl_aktivasi'), tpl_reminder:await getSetting('wa_tpl_reminder','')||waDefaultTpl('wa_tpl_reminder'), salam:await getSetting('wa_salam_list','')||"Halo\nHai\nAssalamualaikum" };
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Template Pesan WA</h1><p className="text-sm text-muted-foreground">Placeholder: {"{nama}"}, {"{periode}"}, {"{nominal}"}, {"{nomor}"}, {"{jatuh_tempo}"}, {"{tanggal_lunas}"}, {"{admin}"}, {"{ppp}"}.</p></div>
 <WaTemplatesForm cfg={cfg}/></div>); }
