// @ts-nocheck
import { initDb, q, q1 } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";
import { rupiah } from "@/lib/server/helpers";

import MassForm from './MassForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { monthLocal } from "@/lib/server/helpers";
import { getSetting } from "@/lib/server/db";
export const metadata={title:'Tagihan Massal'}; export const dynamic='force-dynamic';
export default async function Page({searchParams}:any){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const sp=(await searchParams)||{};
 const periode=/^\d{4}-\d{2}$/.test(sp.periode||'')?sp.periode:monthLocal();
 const tglDefault=Math.min(28,Math.max(1,Number(await getSetting('batas_bayar_tgl','11'))||11));
 const batas=/^\d{4}-\d{2}-\d{2}$/.test(sp.batas||'')?sp.batas:(periode+'-'+String(tglDefault).padStart(2,'0'));
 const scope=['aktif','isolir','semua'].includes(sp.scope)?sp.scope:'aktif';
 const periodesRows=await q("SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24");
 let opts=periodesRows.map((r:any)=>r.periode_bulan); if(!opts.includes(monthLocal())) opts.push(monthLocal()); opts=[...new Set(opts)].sort().reverse();
 const inScope=scope==='aktif'?"('aktif')":scope==='isolir'?"('isolir')":"('aktif','isolir')";
 const belum=await q(`SELECT c.id, c.nama_pelanggan, c.whatsapp, c.status as cstatus, p.nama_paket, p.harga FROM customers c JOIN packages p ON p.id=c.package_id WHERE c.status IN ${inScope} AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?) ORDER BY c.nama_pelanggan`,periode);
 const belumTotal=belum.reduce((s:number,r:any)=>s+Number(r.harga||0),0);
 const waOn=String(await getSetting('wa_enabled','0'))==='1';
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keuangan</p><h1 className="text-xl font-semibold sm:text-2xl">Tagihan Massal</h1><p className="text-sm text-muted-foreground">Buat tagihan untuk pelanggan yang belum memiliki tagihan pada periode terpilih.</p></div>
 <MassForm periode={periode} batas={batas} scope={scope} opts={opts} tglDefault={tglDefault} waOn={waOn} count={belum.length}/>
 <Card><CardHeader><CardTitle>Belum Ada Tagihan — {periode}</CardTitle><CardDescription>{belum.length} pelanggan • total {rupiah(belumTotal)} • scope: {scope}</CardDescription></CardHeader><CardContent>
 {belum.length===0?<p className="text-sm text-muted-foreground">Semua pelanggan dalam scope sudah memiliki tagihan periode ini.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>Paket</TableHead><TableHead>Harga</TableHead><TableHead>Status</TableHead><TableHead>WA</TableHead></TableRow></TableHeader><TableBody>
 {belum.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.nama_pelanggan}</TableCell><TableCell>{r.nama_paket}</TableCell><TableCell>{rupiah(r.harga)}</TableCell><TableCell>{r.cstatus}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell></TableRow>))}
 </TableBody></Table></div>}
 </CardContent></Card></div>); }
