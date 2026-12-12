// @ts-nocheck
import { initDb, q, q1, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";
import { rupiah } from "@/lib/server/helpers";

import TopologiForm from './TopologiForm';
import TopologiActions from './TopologiActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
export const metadata={title:'Topologi'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(!['super_admin','teknisi'].includes(u.role)) redirect('/dashboard');
 const rows=await q('SELECT * FROM odp ORDER BY nama_odp ASC');
 const mapsUrl=(r:any)=>r.koordinat?`https://www.google.com/maps?q=${encodeURIComponent(r.koordinat)}`:null;
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Jaringan</p><h1 className="text-xl font-semibold sm:text-2xl">Topologi / ODP</h1><p className="text-sm text-muted-foreground">Titik ODP beserta koordinat lokasi.</p></div>
 <TopologiForm/>
 <Card><CardHeader><CardTitle>Daftar ODP</CardTitle><CardDescription>{rows.length} ODP</CardDescription></CardHeader><CardContent>
 {rows.length===0?<p className="text-sm text-muted-foreground">Belum ada ODP.</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map((r:any)=>(<div key={r.id} className="rounded-lg border p-4"><div className="flex items-start justify-between gap-2"><div><div className="font-medium">{r.nama_odp}</div><div className="text-xs text-muted-foreground">{r.koordinat||'Koordinat belum diisi'}</div>{r.latitude?<div className="font-mono text-xs text-muted-foreground">{r.latitude}, {r.longitude}</div>:null}</div><TopologiActions row={r}/></div>{mapsUrl(r)?<Button className="mt-3" size="sm" variant="outline" asChild><a href={mapsUrl(r)} target="_blank" rel="noreferrer">Buka di Maps</a></Button>:null}</div>))}</div>}
 </CardContent></Card></div>); }
