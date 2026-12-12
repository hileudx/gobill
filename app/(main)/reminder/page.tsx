// @ts-nocheck
import { initDb, q, q1, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";
import { rupiah } from "@/lib/server/helpers";

import ReminderForm from './ReminderForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
export const metadata={title:'Reminder WA'}; export const dynamic='force-dynamic';
export default async function Page({searchParams}:any){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const sp=(await searchParams)||{};
 const hari=Math.max(0,Math.min(60,Number(sp.hari ?? 0)||0));
 const periode=/^\d{4}-\d{2}$/.test(sp.periode||'')?sp.periode:'';
 const periodes=await q("SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24");
 let sql=`SELECT i.id, i.nomor_tagihan, i.total_tagihan, i.batas_bayar, i.periode_bulan, c.id AS cid, c.nama_pelanggan AS cname, c.whatsapp, (SELECT 1 FROM wa_queue w WHERE w.status='pending' AND w.customer_id=i.customer_id AND w.pesan LIKE '%' || i.nomor_tagihan || '%' LIMIT 1) AS wa_pending FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)=date('now','localtime','+' || ? || ' day')`;
 const params=[hari]; if(periode){ sql+=' AND i.periode_bulan=?'; params.push(periode); } sql+=' ORDER BY c.nama_pelanggan';
 const rows=await q(sql,...params);
 const reminderPending=rows.filter((r:any)=>r.wa_pending).length;
 const waOn=String(await getSetting('wa_enabled','0'))==='1';
 const waPending=Number((await q1("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'"))?.c ?? 0);
 const d=new Date(); d.setDate(d.getDate()+hari); const hariTanggal=d.toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Reminder WA</h1><p className="text-sm text-muted-foreground">Jatuh tempo {hariTanggal} (H-{hari}) — {rows.length} tagihan{periode?`, periode ${periode}`:''}.</p></div>
 {!waOn?<Alert variant="destructive"><AlertTitle>Gateway WhatsApp nonaktif</AlertTitle><AlertDescription>Pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</AlertDescription></Alert>:null}
 <ReminderForm hari={hari} periode={periode} periodes={periodes} waOn={waOn}/>
 <Card><CardHeader><CardTitle>Tagihan Jatuh Tempo</CardTitle><CardDescription>{reminderPending} sudah antre reminder • {waPending} antrean WA pending total</CardDescription></CardHeader><CardContent>
 {rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada tagihan jatuh tempo pada tanggal ini.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>Nomor / Periode</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>WA</TableHead><TableHead>Status Antrean</TableHead></TableRow></TableHeader><TableBody>
 {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.cname}</TableCell><TableCell><div className="font-mono text-xs">{r.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{r.periode_bulan}</div></TableCell><TableCell>{r.batas_bayar}</TableCell><TableCell>{rupiah(r.total_tagihan)}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell><TableCell>{r.wa_pending?<Badge variant="secondary">Sudah antre</Badge>:<Badge variant="outline">Belum</Badge>}</TableCell></TableRow>))}
 </TableBody></Table></div>}
 </CardContent></Card></div>); }
