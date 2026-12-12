// @ts-nocheck
import { initDb, q } from "@/lib/server/db";
import { getCurrentUser } from "@/lib/server/session";
import { redirect } from "next/navigation";

import ProfileForms from './ProfileForms';
import { getSetting } from "@/lib/server/db";
export const metadata={title:'Profil'}; export const dynamic='force-dynamic';
export default async function Page(){ await initDb(); const u=await getCurrentUser(); if(!u) redirect('/login');
 const appName=await getSetting('app_name','GoBill')||'GoBill'; const appLogo=await getSetting('app_logo','')||'';
 return (<div className="space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Akun</p><h1 className="text-xl font-semibold sm:text-2xl">Profil & Pengaturan</h1><p className="text-sm text-muted-foreground">Ubah password dan identitas aplikasi.</p></div>
 <ProfileForms user={u} appName={appName} appLogo={appLogo} isAdmin={u.role==='super_admin'}/></div>); }
