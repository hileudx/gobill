'use client';
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { Download, Loader2, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { apiPost } from '@/components/shared/ui';

export default function ImportForm(){
  const [csv, setCsv] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [result, setResult] = React.useState<any>(null);
  const template = 'nama,whatsapp,alamat,pppoe_username,router,paket,status\nBudi Santoso,081234567890,Jl. Mawar No.1,budi01,Router Utama,Paket 10 Mbps,aktif';
  async function submit(e:any){
    e.preventDefault(); setBusy(true);
    const { ok, data } = await apiPost('/api/customers/import', { csv_data: csv });
    setBusy(false);
    if(!ok||data.success===false){ toast.error(data.message||'Impor gagal'); return; }
    setResult(data); toast.success(data.message);
  }
  return (
    <div className="space-y-4 max-w-3xl">
      <Card>
        <CardHeader><CardTitle>Data CSV</CardTitle><CardDescription>Router & paket dicocokkan berdasarkan nama (huruf besar/kecil diabaikan). PPPoE duplikat dilewati.</CardDescription></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <Textarea value={csv} onChange={e=>setCsv(e.target.value)} rows={10} placeholder={template} className="font-mono text-xs" required />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy}>{busy?<Loader2 className="animate-spin"/>:<Upload className="h-4 w-4"/>}Impor</Button>
              <Button type="button" variant="outline" onClick={()=>{ const blob=new Blob(['\uFEFF'+template],{type:'text/csv'}); const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='template-impor-pelanggan.csv'; a.click(); }}><Download className="h-4 w-4"/>Unduh Template CSV</Button>
            </div>
          </form>
        </CardContent>
      </Card>
      {result ? (
        <Alert variant={result.errors?.length?'destructive':'default'}>
          <AlertTitle>{result.message}</AlertTitle>
          <AlertDescription>{result.errors?.length?<ul className="mt-2 list-disc pl-5">{result.errors.map((e:string,i:number)=><li key={i}>{e}</li>)}</ul>:'Semua baris berhasil diimpor.'}</AlertDescription>
        </Alert>
      ):null}
    </div>
  );
}
