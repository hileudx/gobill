// @ts-nocheck
import { initDb, q, q1, getSetting } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import UnmanagedActions from './UnmanagedActions';
import { RouterOSClient } from "@/lib/server/routeros"; import { decryptRouter } from "@/lib/server/crypto";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
export const metadata={title:'Unmanaged'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login');
 const routers=await q('SELECT * FROM routers ORDER BY lokasi_site ASC');
 const packages=await q('SELECT * FROM packages ORDER BY nama_paket ASC');
 const pppoeList=await q("SELECT pppoe_username FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username != ''");
 const known=new Set(pppoeList.map((r:any)=>r.pppoe_username));
 const rows:any[]=[], down:string[]=[];
 for(const raw of routers){ const router=decryptRouter(raw); const api=new RouterOSClient({host:router.ip_address,port:router.api_port||8728,user:router.api_username,password:router.api_password,timeout:5000});
  try{ const ok=await api.connect(); if(!ok){ down.push(router.lokasi_site||router.ip_address); api.disconnect(); continue; }
   const active=await api.comm('/ppp/active/print');
   for(const s of active){ if(s&&s.name&&!known.has(s.name)&&!s['!trap']) rows.push({router_id:router.id,router_name:router.lokasi_site||router.ip_address,username:s.name,ip:s.address||'-',service:s.service||'-',uptime:s.uptime||'-'}); }
   api.disconnect(); }catch{ down.push(router.lokasi_site||router.ip_address); try{api.disconnect();}catch{} } }
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-2xl font-semibold">Unmanaged (PPPoE Aktif Tanpa Data)</h1><p className="text-sm text-muted-foreground">Sesi PPPoE yang aktif di MikroTik tapi belum terdaftar.</p></div>
 {down.length?<Alert variant="destructive"><AlertTitle>Router tidak terjangkau</AlertTitle><AlertDescription>{down.join(', ')}</AlertDescription></Alert>:null}
 <Card><CardHeader><CardTitle>Hasil Scan — {rows.length} sesi</CardTitle><CardDescription>Dari {routers.length} router</CardDescription></CardHeader><CardContent>
 {rows.length===0?<p className="text-sm text-muted-foreground">Tidak ada sesi unmanaged — semua PPPoE aktif sudah terdaftar.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Username</TableHead><TableHead>Router</TableHead><TableHead>IP</TableHead><TableHead>Service</TableHead><TableHead>Uptime</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
 {rows.map((r:any,i:number)=>(<TableRow key={i}><TableCell className="font-mono text-xs">{r.username}</TableCell><TableCell>{r.router_name}</TableCell><TableCell>{r.ip}</TableCell><TableCell><Badge variant="secondary">{r.service}</Badge></TableCell><TableCell>{r.uptime}</TableCell><TableCell className="text-right"><UnmanagedActions row={r} routers={routers} packages={packages}/></TableCell></TableRow>))}
 </TableBody></Table></div>}
 </CardContent></Card></div>); }
