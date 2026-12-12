// @ts-nocheck
import { initDb, q } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import RouterForm from './RouterForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import RouterActions from './RouterActions';
export const metadata={title:'Router'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const rows=await q('SELECT id,lokasi_site,ip_address,api_username,api_port,remote_port,status,last_check FROM routers ORDER BY id DESC');
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-xl font-semibold sm:text-2xl">Router MikroTik</h1><p className="text-sm text-muted-foreground">Kelola koneksi MikroTik (API RouterOS) & port remote pelanggan.</p></div>
 <RouterForm/>
 <Card><CardHeader><CardTitle>Daftar Router</CardTitle><CardDescription>{rows.length} router</CardDescription></CardHeader><CardContent>
 {rows.length===0?<p className="text-sm text-muted-foreground">Belum ada router.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Lokasi</TableHead><TableHead>IP / Port API</TableHead><TableHead>Username</TableHead><TableHead>Port Remote</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
 {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.lokasi_site||'-'}</TableCell><TableCell className="font-mono text-xs">{r.ip_address}:{r.api_port||8728}</TableCell><TableCell>{r.api_username||'-'}</TableCell><TableCell>{r.remote_port||22}</TableCell><TableCell>{r.status==='online'?<Badge>Online</Badge>:r.status==='offline'?<Badge variant="destructive">Offline</Badge>:<Badge variant="outline">{r.status||'unknown'}</Badge>}<div className="text-xs text-muted-foreground">{r.last_check||''}</div></TableCell><TableCell className="text-right"><RouterActions row={r}/></TableCell></TableRow>))}
 </TableBody></Table></div>}
 </CardContent></Card></div>); }
