// @ts-nocheck
import { initDb, q } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import UserForm from './UserForm'; import UserActions from './UserActions';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
export const metadata={title:'Pengguna'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login'); if(u.role!=='super_admin') redirect('/dashboard');
 const rows=await q('SELECT id,username,name,role FROM users ORDER BY id ASC');
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-xl font-semibold sm:text-2xl">Pengguna</h1><p className="text-sm text-muted-foreground">Kelola akun admin & teknisi.</p></div>
 <UserForm meId={u.id}/>
 <Card><CardHeader><CardTitle>Daftar Pengguna</CardTitle><CardDescription>{rows.length} pengguna</CardDescription></CardHeader><CardContent>
 <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Username</TableHead><TableHead>Role</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
 {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.name}{r.id===u.id?' (Anda)':''}</TableCell><TableCell className="font-mono text-xs">{r.username}</TableCell><TableCell>{r.role==='super_admin'?<Badge>Super Admin</Badge>:<Badge variant="secondary">Teknisi</Badge>}</TableCell><TableCell className="text-right">{r.id!==u.id?<UserActions row={r}/>:<span className="text-xs text-muted-foreground">—</span>}</TableCell></TableRow>))}
 </TableBody></Table></div></CardContent></Card></div>); }
