'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { Eye, MonitorSmartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function CustomerActions({ row }: any) {
  const [pendingRemote, setPendingRemote] = React.useState(false);
  async function remote(){
    if(row.status_koneksi!=='online'){ toast.warning('Pelanggan sedang offline — remote tidak tersedia.'); return; }
    setPendingRemote(true);
    try{
      const res=await fetch('/api/remote_customer',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({customer_id:row.id})});
      const d=await res.json().catch(()=>({}));
      if(!res.ok||d.success===false){ toast.error(d.message||'Gagal remote'); }
      else { toast.success(d.message); if(d.url) window.open(d.url,'_blank'); }
    }catch{ toast.error('Gagal menghubungi server'); } finally{ setPendingRemote(false); }
  }
  return (
    <div className="flex items-center justify-end gap-1">
      <Button size="icon-sm" variant="outline" asChild title="Detail pelanggan"><a href={'/customers/' + row.id}><Eye className="h-4 w-4" /></a></Button>
      <Button size="icon-sm" variant="outline" title="Remote modem pelanggan" onClick={remote} disabled={pendingRemote}><MonitorSmartphone className="h-4 w-4" /></Button>
    </div>
  );
}
