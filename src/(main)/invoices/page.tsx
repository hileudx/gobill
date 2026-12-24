"use client";
// @ts-nocheck
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah, formatTanggal, formatTanggalWaktu } from '@/lib/client/format';
import { labelMetode } from '@/lib/client/labels';
import InvoiceActions from './InvoiceActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import Pagination from '@/components/shared/Pagination';
import CategoryTabs from '@/components/shared/CategoryTabs';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { DensityToggle, STICKY_ACTION_CELL, STICKY_ACTION_HEAD, densityTableClass, useTableDensity } from '@/components/shared/TableDensity';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Download, Loader2, Send, X } from 'lucide-react';
import { toast } from 'sonner';
function Inner(){
  const sp = useSearchParams()[0];
  const filter=sp?.get('filter')||''; const page=Number(sp?.get('page')||'1')||1; const q=sp?.get('q')||''; const periode=sp?.get('periode')||'';
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState(''); const [canAdmin,setCanAdmin]=React.useState(false); const [canWa,setCanWa]=React.useState(false); const [canView,setCanView]=React.useState(false);
  const [selected,setSelected]=React.useState<any[]>([]); const [bulkBusy,setBulkBusy]=React.useState(false); const [confirmBulk,setConfirmBulk]=React.useState(false); const [bulkResult,setBulkResult]=React.useState<any>(null);
  const [density,setDensity]=useTableDensity();
  const [qInput,setQInput]=React.useState(q); const [periodeInput,setPeriodeInput]=React.useState(periode);
  const key=filter+'|'+page+'|'+q+'|'+periode;
  React.useEffect(()=>{ setQInput(q); setPeriodeInput(periode); },[q,periode]);
  React.useEffect(()=>{ setSelected([]); setConfirmBulk(false); },[key]);
  React.useEffect(()=>{ apiFetch('/api/me',{credentials:'same-origin'}).then(r=>r.json()).then((j:any)=>{const perms=j?.permissions||[]; setCanAdmin(perms.includes('invoices.pay')); setCanWa(perms.includes('wa.send')||j?.user?.role==='super_admin'); setCanView(perms.includes('invoices.view')||j?.user?.role==='super_admin');}).catch(()=>{});
    const qs=new URLSearchParams(); qs.set('page',String(page)); if(filter)qs.set('filter',filter); if(q)qs.set('q',q); if(periode)qs.set('periode',periode);
    apiFetch('/api/invoices/data?'+qs.toString(),{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[key]);
  const rows=d?.rows||[], total=d?.total||0, perPage=d?.perPage||25, cur=d?.page||page, totalHariIni=d?.totalHariIni??null, summary=d?.summary||null, periodes=d?.periodes||[];
  const filterLabel={berjalan:'Tagihan Berjalan',lunas:'Tagihan Lunas',nunggak:'Tagihan Nunggak'}[filter]||'Semua Tagihan';
  // Tab kategori sinkron dengan query `filter` yang sama dengan sidebar;
  // pencarian (q) & periode dipertahankan, halaman direset ke pertama.
  const tabHref=(f:string)=>{ const qs=new URLSearchParams(); if(f)qs.set('filter',f); if(q)qs.set('q',q); if(periode)qs.set('periode',periode); const t=qs.toString(); return '/invoices'+(t?'?'+t:''); };
  const tabs=[{label:'Semua',href:tabHref(''),active:!filter},{label:'Berjalan',href:tabHref('berjalan'),active:filter==='berjalan'},{label:'Nunggak',href:tabHref('nunggak'),active:filter==='nunggak'},{label:'Lunas',href:tabHref('lunas'),active:filter==='lunas'}];
  // Bulk WA: hanya tagihan belum lunas di halaman aktif yang bisa dipilih.
  const eligibleRows=rows.filter((r:any)=>!['paid','lunas'].includes(r.status));
  const selectedRows=eligibleRows.filter((r:any)=>selected.includes(r.id));
  const allSelected=eligibleRows.length>0&&selectedRows.length===eligibleRows.length;
  const toggleRow=(id:any,on:boolean)=>setSelected((sel:any[])=>on?[...new Set([...sel,id])]:sel.filter((x:any)=>x!==id));
  const exportQs=new URLSearchParams(); if(filter)exportQs.set('filter',filter); if(q)exportQs.set('q',q); if(periode)exportQs.set('periode',periode);
  const exportHref='/api/invoices/export'+(exportQs.toString()?'?'+exportQs.toString():'');
  async function sendBulk(){
    if(bulkBusy||selectedRows.length===0) return;
    setBulkBusy(true);
    try{
      const r=await apiFetch('/api/wa_send_invoice_bulk',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({invoice_ids:selectedRows.map((x:any)=>x.id)})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok||j.success===false){ toast.error(j.message||'Gagal mengantrekan WA bulk.'); return; }
      setBulkResult(j); setSelected([]); setConfirmBulk(false); toast.success(j.message||'WA bulk diantrekan.');
    }catch{ toast.error('Gagal menghubungi server.'); }
    finally{ setBulkBusy(false); }
  }
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keuangan</p><h1 className="text-xl font-semibold sm:text-2xl">{filterLabel}</h1><p className="text-sm text-muted-foreground">{total} tagihan</p></div>
  <CategoryTabs label="Kategori tagihan" items={tabs}/>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {totalHariIni!==null?<Alert><AlertTitle>Total lunas hari ini</AlertTitle><AlertDescription className="text-lg font-semibold">{rupiah(totalHariIni)}</AlertDescription></Alert>:null}
  {summary?<div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
   {[{t:'Berjalan',n:summary.berjalanCount,v:summary.berjalanTotal},{t:'Jatuh tempo ≤7 hari',n:summary.jatuhTempoCount,v:summary.jatuhTempoTotal,extra:canWa?'reminder':undefined},{t:'Nunggak',n:summary.nunggakCount,v:summary.nunggakTotal,extra:summary.nunggakPelanggan!=null?`${summary.nunggakPelanggan} pelanggan`:undefined},{t:'Lunas hari ini',n:null,v:summary.lunasHariIni}].map((c:any)=>(<Card key={c.t}><CardHeader className="pb-2"><CardDescription>{c.t}</CardDescription><CardTitle className="text-base break-words sm:text-lg">{rupiah(c.v)}{c.n!=null?` • ${c.n} tagihan`:''}</CardTitle>{c.extra==='reminder'?<a href="/wa?tab=reminder" className="text-xs font-medium text-primary underline">Kirim Reminder WA</a>:c.extra?<p className="text-xs text-muted-foreground">{c.extra}</p>:null}</CardHeader></Card>))}
  </div>:null}
  <form method="get" action="/invoices" className="flex flex-wrap items-end gap-2">
   {filter?<input type="hidden" name="filter" value={filter}/>:null}
   <div className="min-w-[200px] flex-1 space-y-1"><Label htmlFor="inv-q">Cari</Label><Input id="inv-q" name="q" value={qInput} onChange={(e:any)=>setQInput(e.target.value)} placeholder="Nama / nomor tagihan / no. WA"/></div>
   <div className="space-y-1 w-[170px]"><Label htmlFor="inv-periode">Periode</Label><select id="inv-periode" name="periode" value={periodeInput} onChange={(e:any)=>setPeriodeInput(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"><option value="">Semua periode</option>{periodes.map((pp:any)=><option key={pp} value={pp}>{pp}</option>)}</select></div>
   <Button type="submit" size="sm">Terapkan</Button>
   {canView?<Button type="button" size="sm" variant="outline" asChild title="Unduh CSV semua tagihan sesuai filter/kategori/pencarian aktif"><a href={exportHref} download><Download className="h-4 w-4"/>Ekspor CSV</a></Button>:null}
   {(q||periode)?<a className="text-sm underline" href={filter?`/invoices?filter=${filter}`:'/invoices'}>Reset</a>:null}
  </form>
  {canWa&&selectedRows.length>0?<div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2" role="region" aria-label="Aksi bulk tagihan">
    <span className="text-sm font-medium">{selectedRows.length} tagihan dipilih</span>
    <Button type="button" size="sm" disabled={bulkBusy} onClick={()=>setConfirmBulk(true)}><Send className="h-4 w-4"/>Kirim WA ({selectedRows.length})</Button>
    <Button type="button" size="sm" variant="outline" disabled={bulkBusy} onClick={()=>setSelected([])}><X className="h-4 w-4"/>Batal pilih</Button>
  </div>:null}
  {bulkResult?<Alert><AlertTitle>Hasil Bulk WA</AlertTitle><AlertDescription>
    <p>{bulkResult.message}</p>
    {(bulkResult.details||[]).filter((x:any)=>x.status!=='antre').length?<ul className="mt-1 list-disc pl-5 text-xs">{(bulkResult.details||[]).filter((x:any)=>x.status!=='antre').slice(0,20).map((x:any)=><li key={x.invoice_id}>{x.nama||x.nomor_tagihan||('Tagihan '+x.invoice_id)}: {x.status==='gagal'?'gagal':'dilewati'} — {x.alasan||''}</li>)}</ul>:null}
    <button type="button" className="mt-1 text-xs underline" onClick={()=>setBulkResult(null)}>Tutup</button>
  </AlertDescription></Alert>:null}
  <Card><CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2"><div><CardTitle>{filterLabel}</CardTitle><CardDescription>Nominal, status pembayaran & tanggal lunas</CardDescription></div><DensityToggle density={density} onChange={setDensity}/></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada tagihan pada kategori / pencarian ini.</p>:<>{/* Desktop (>=md): tabel, kolom Aksi sticky kanan, Lunas/Oleh/Metode digabung satu sel bertumpuk */}
  <div className="hidden overflow-x-auto md:block"><Table className={densityTableClass(density)}><TableHeader><TableRow>{canWa?<TableHead className="w-10"><input type="checkbox" className="h-4 w-4 accent-primary" aria-label="Pilih semua tagihan belum lunas di halaman ini" checked={allSelected} disabled={eligibleRows.length===0} onChange={(e:any)=>setSelected(e.target.checked?eligibleRows.map((r:any)=>r.id):[])}/></TableHead>:null}<TableHead>Nomor / Periode</TableHead><TableHead>Pelanggan</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>Status</TableHead>{filter==='lunas'||filter===''?<TableHead>Pembayaran</TableHead>:null}<TableHead className={STICKY_ACTION_HEAD}>Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>{ const paid=['paid','lunas'].includes(r.status); return (<TableRow key={r.id}>
  {canWa?<TableCell><input type="checkbox" className="h-4 w-4 accent-primary" aria-label={'Pilih tagihan '+(r.cname||r.nomor_tagihan)+' untuk kirim WA bulk'} checked={selected.includes(r.id)} disabled={paid} title={paid?'Sudah lunas — tidak ikut bulk WA tagihan':undefined} onChange={(e:any)=>toggleRow(r.id,e.target.checked)}/></TableCell>:null}
  <TableCell><div className="font-mono text-xs">{r.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{r.periode_bulan}</div></TableCell>
  <TableCell className="max-w-[180px] whitespace-normal break-words"><CustomerNameLink id={r.customer_id} name={r.cname}/></TableCell><TableCell>{formatTanggal(r.batas_bayar)}</TableCell><TableCell className="font-medium">{rupiah(r.total_tagihan)}</TableCell>
  <TableCell>{paid?<Badge>Lunas</Badge>:<Badge variant="destructive">{filter==='nunggak'?'Nunggak':'Belum Lunas'}</Badge>}</TableCell>
  {(filter==='lunas'||filter==='')?(paid?<TableCell><div className="text-xs">{formatTanggalWaktu(r.tanggal_bayar||r.tanggal_lunas)}</div><div className="text-xs text-muted-foreground">{labelMetode(r.metode)}{r.admin_name?' • oleh '+r.admin_name:''}</div></TableCell>:<TableCell className="text-muted-foreground">—</TableCell>):null}
  <TableCell className={STICKY_ACTION_CELL}><InvoiceActions row={r} canAdmin={canAdmin} canWa={canWa}/></TableCell></TableRow>); })}
  </TableBody></Table></div>
  {/* Mobile (<md): kartu per baris, tanpa geser horizontal; checkbox bulk & aksi sama seperti desktop */}
  <div className="space-y-3 md:hidden">
   {canWa&&eligibleRows.length>0?<label className="flex min-h-11 items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-5 w-5 accent-primary" aria-label="Pilih semua tagihan belum lunas di halaman ini" checked={allSelected} onChange={(e:any)=>setSelected(e.target.checked?eligibleRows.map((r:any)=>r.id):[])}/>Pilih semua belum lunas ({eligibleRows.length})</label>:null}
   {rows.map((r:any)=>{ const paid=['paid','lunas'].includes(r.status); return (
   <div key={r.id} className="rounded-xl border p-3">
    <div className="flex items-start gap-2">
     {canWa?<input type="checkbox" className="mt-1 h-5 w-5 shrink-0 accent-primary" aria-label={'Pilih tagihan '+(r.cname||r.nomor_tagihan)+' untuk kirim WA bulk'} checked={selected.includes(r.id)} disabled={paid} title={paid?'Sudah lunas — tidak ikut bulk WA tagihan':undefined} onChange={(e:any)=>toggleRow(r.id,e.target.checked)}/>:null}
     <div className="min-w-0 flex-1"><CustomerNameLink id={r.customer_id} name={r.cname} className="break-words"/><div className="font-mono text-xs text-muted-foreground">{r.nomor_tagihan} • {r.periode_bulan}</div></div>
     {paid?<Badge>Lunas</Badge>:<Badge variant="destructive">{filter==='nunggak'?'Nunggak':'Belum Lunas'}</Badge>}
    </div>
    <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2"><span className="text-base font-semibold">{rupiah(r.total_tagihan)}</span><span className="text-xs text-muted-foreground">Jatuh tempo {formatTanggal(r.batas_bayar)}</span></div>
    {paid?<p className="mt-1 text-xs text-muted-foreground">Lunas {formatTanggalWaktu(r.tanggal_bayar||r.tanggal_lunas)} • {labelMetode(r.metode)}{r.admin_name?' • oleh '+r.admin_name:''}</p>:null}
    <div className="mt-3 [&>div]:flex-wrap [&>div]:justify-start [&_button]:min-h-11"><InvoiceActions row={r} canAdmin={canAdmin} canWa={canWa}/></div>
   </div>); })}
  </div><Pagination basePath="/invoices" params={{ ...(filter?{filter}:{}), ...(q?{q}:{}), ...(periode?{periode}:{}) }} page={cur} perPage={perPage} total={total} /></>}
  </CardContent></Card>
  <Dialog open={confirmBulk} onOpenChange={(o:boolean)=>{ if(!bulkBusy) setConfirmBulk(o); }}>
   <DialogContent>
    <DialogHeader><DialogTitle>Kirim WA ke {selectedRows.length} Penerima?</DialogTitle>
    <DialogDescription>Pesan tagihan akan diantrekan ke nomor WA berikut. Bila gateway WA nonaktif, pesan tetap masuk antrean dan terkirim setelah WA diaktifkan. Tagihan yang sudah lunas, tanpa nomor valid, atau sudah antre akan dilewati dan dilaporkan.</DialogDescription></DialogHeader>
    <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">
     {selectedRows.slice(0,10).map((r:any)=>(<li key={r.id} className="flex justify-between gap-4"><span className="font-medium">{r.cname}</span><span className="font-mono text-xs text-muted-foreground">{r.whatsapp||'tanpa nomor'} • {r.nomor_tagihan}</span></li>))}
     {selectedRows.length>10?<li className="text-xs text-muted-foreground">…dan {selectedRows.length-10} penerima lainnya</li>:null}
    </ul>
    <DialogFooter>
     <Button type="button" variant="outline" disabled={bulkBusy} onClick={()=>setConfirmBulk(false)}>Batal</Button>
     <Button type="button" disabled={bulkBusy||selectedRows.length===0} onClick={sendBulk}>{bulkBusy?<Loader2 className="animate-spin"/>:null}Ya, Antrekan {selectedRows.length} WA</Button>
    </DialogFooter>
   </DialogContent>
  </Dialog>
  </div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
