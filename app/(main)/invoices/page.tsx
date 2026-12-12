// @ts-nocheck
import { initDb, q, q1 } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";
import { rupiah } from "@/lib/server/helpers";

import InvoiceActions from './InvoiceActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import Pagination from '@/components/shared/Pagination';
export const metadata={title:'Tagihan'}; export const dynamic='force-dynamic';
export default async function Page({searchParams}:any){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login');
 const sp=(await searchParams)||{}; const filter=['berjalan','lunas','nunggak'].includes(sp.filter)?sp.filter:'';
 let where=''; if(filter==='berjalan') where="WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) >= date('now','localtime')"; else if(filter==='lunas') where="WHERE i.status IN ('paid','lunas')"; else if(filter==='nunggak') where="WHERE i.status NOT IN ('paid','lunas') AND date(i.batas_bayar) < date('now','localtime')";
 const PER_PAGE=25; const total=Number((await q1(`SELECT COUNT(*) as c FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh ${where}`))?.c ?? 0); const totalPages=Math.max(1,Math.ceil(total/PER_PAGE)); const page=Math.min(Math.max(1,parseInt(String(sp.page||'1'),10)||1),totalPages); const offset=(page-1)*PER_PAGE;
 const rows=await q(`SELECT i.*, c.nama_pelanggan AS cname, py.tanggal_bayar, u.name AS admin_name FROM invoices i JOIN customers c ON c.id=i.customer_id LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users u ON u.id=py.diproses_oleh ${where} ORDER BY i.batas_bayar DESC, i.id DESC LIMIT ? OFFSET ?`, PER_PAGE, offset);
 let totalHariIni=null; if(filter==='lunas'){ totalHariIni=Number((await q1("SELECT COALESCE(SUM(nominal_bayar),0) as s FROM payments WHERE date(tanggal_bayar)=date('now','localtime')"))?.s ?? 0); }
 const filterLabel={berjalan:'Tagihan Berjalan',lunas:'Tagihan Lunas',nunggak:'Tagihan Nunggak'}[filter]||'Semua Tagihan';
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keuangan</p><h1 className="text-xl font-semibold sm:text-2xl">{filterLabel}</h1><p className="text-sm text-muted-foreground">{total} tagihan — pilih kategori lewat menu sidebar.</p></div>
 {totalHariIni!==null?<Alert><AlertTitle>Total lunas hari ini</AlertTitle><AlertDescription className="text-lg font-semibold">{rupiah(totalHariIni)}</AlertDescription></Alert>:null}
 <Card><CardHeader><CardTitle>{filterLabel}</CardTitle><CardDescription>Nominal, status pembayaran & tanggal lunas</CardDescription></CardHeader><CardContent>
 {rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada tagihan pada kategori ini.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nomor / Periode</TableHead><TableHead>Pelanggan</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>Status</TableHead>{filter==='lunas'||filter===''?(<><TableHead>Lunas</TableHead><TableHead>Oleh</TableHead></>):null}<TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
 {rows.map((r:any)=>{ const paid=['paid','lunas'].includes(r.status); return (<TableRow key={r.id}>
 <TableCell><div className="font-mono text-xs">{r.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{r.periode_bulan}</div></TableCell>
 <TableCell className="font-medium">{r.cname}</TableCell><TableCell>{r.batas_bayar||'-'}</TableCell><TableCell>{rupiah(r.total_tagihan)}</TableCell>
 <TableCell>{paid?<Badge>Lunas</Badge>:<Badge variant="destructive">{filter==='nunggak'?'Nunggak':'Belum Lunas'}</Badge>}</TableCell>
 {(filter==='lunas'||filter==='')?(<><TableCell>{r.tanggal_bayar||r.tanggal_lunas||'-'}</TableCell><TableCell>{r.admin_name||'-'}</TableCell></>):null}
 <TableCell className="text-right"><InvoiceActions row={r} canAdmin={u.role==='super_admin'}/></TableCell></TableRow>); })}
 </TableBody></Table></div>}
 <Pagination basePath="/invoices" params={filter ? { filter } : {}} page={page} perPage={PER_PAGE} total={total} />
 </CardContent></Card></div>); }
