// @ts-nocheck
import * as React from 'react';
import ProfileForms from './ProfileForms';
export default function Page(){
  const [d,setD]=React.useState<any>(null); const [err,setErr]=React.useState('');
  React.useEffect(()=>{ fetch('/api/profile/data',{credentials:'same-origin'}).then(async r=>{ const j=await r.json().catch(()=>({})); if(r.status===401){window.location.replace('/login');return;} if(!j.success){setErr(j.message||'Gagal memuat data.');return;} setD(j); }).catch(()=>setErr('Tidak dapat menghubungi server.')); },[]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Akun</p><h1 className="text-xl font-semibold sm:text-2xl">Profil & Pengaturan</h1><p className="text-sm text-muted-foreground">Ubah password dan identitas aplikasi.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<ProfileForms user={d.user} appName={d.appName} appLogo={d.appLogo} isAdmin={d.isAdmin}/>}</div>);
}
