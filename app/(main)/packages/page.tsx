// @ts-nocheck
import { initDb, q } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import { getMikrotikPppProfiles } from "@/lib/server/services";
import PackageForm from './PackageForm';
import PackageActions from './PackageActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { rupiah } from "@/lib/server/helpers";
export const metadata={title:'Paket'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const rows=await q('SELECT * FROM packages ORDER BY harga ASC');
 let mt={profiles:[],source:'',error:null}; try{ mt=await getMikrotikPppProfiles(); }catch(e:any){ mt.error=e.message; }
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-xl font-semibold sm:text-2xl">Paket Internet</h1><p className="text-sm text-muted-foreground">Profil PPP di MikroTik disinkronkan sebagai pilihan paket.</p></div>
 {mt.error?<Alert variant="destructive"><AlertTitle>Profil MikroTik belum terbaca</AlertTitle><AlertDescription>{String(mt.error)}</AlertDescription></Alert>:null}
 {mt.profiles?.length?<Alert><AlertTitle>Profil ditemukan: {mt.profiles.length}</AlertTitle><AlertDescription>Sumber: {mt.source||'-'}</AlertDescription></Alert>:null}
 <PackageForm profiles={mt.profiles||[]}/>
 <Card><CardHeader><CardTitle>Daftar Paket</CardTitle><CardDescription>{rows.length} paket</CardDescription></CardHeader><CardContent>
 {rows.length===0?<p className="text-sm text-muted-foreground">Belum ada paket.</p>:<div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nama Paket</TableHead><TableHead>Harga</TableHead><TableHead>Profile MikroTik</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
 {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.nama_paket}</TableCell><TableCell>{rupiah(r.harga)}</TableCell><TableCell><Badge variant="secondary">{r.profile_mikrotik||'default'}</Badge></TableCell><TableCell className="text-right"><PackageActions row={r} profiles={mt.profiles||[]}/></TableCell></TableRow>))}
 </TableBody></Table></div>}
 </CardContent></Card></div>); }
