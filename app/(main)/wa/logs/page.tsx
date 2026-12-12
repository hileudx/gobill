// @ts-nocheck
import { initDb, q, q1, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
export const metadata={title:'Log WA'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const logs=await q(`SELECT l.*, c.nama_pelanggan FROM wa_logs l LEFT JOIN customers c ON c.id=l.customer_id ORDER BY l.id DESC LIMIT 100`);
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl font-semibold sm:text-2xl">Log Pengiriman WA</h1><p className="text-sm text-muted-foreground">100 pengiriman terakhir.</p></div>
 <Card><CardHeader><CardTitle>Log WA</CardTitle><CardDescription>Status terkirim/gagal per pesan</CardDescription></CardHeader><CardContent>
 {logs.length===0?<p className="text-sm text-muted-foreground">Belum ada log.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Tipe</TableHead><TableHead>Pelanggan</TableHead><TableHead>Tujuan</TableHead><TableHead>Status</TableHead><TableHead>Pesan</TableHead></TableRow></TableHeader><TableBody>
 {logs.map((r:any)=>(<TableRow key={r.id}><TableCell className="whitespace-nowrap text-xs">{r.created_at||'-'}</TableCell><TableCell>{r.tipe||'-'}</TableCell><TableCell>{r.nama_pelanggan||'-'}</TableCell><TableCell className="font-mono text-xs">{r.target||'-'}</TableCell><TableCell>{r.status==='terkirim'?<Badge>Terkirim</Badge>:<Badge variant="destructive">{r.status||'gagal'}</Badge>}</TableCell><TableCell className="max-w-md"><div className="line-clamp-2 text-xs">{r.pesan}</div>{r.respon?<div className="line-clamp-1 text-xs text-muted-foreground">{r.respon}</div>:null}</TableCell></TableRow>))}
 </TableBody></Table></div>}
 </CardContent></Card></div>); }
