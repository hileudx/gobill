// @ts-nocheck
import * as React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from 'sonner';

export default function TenantsPage() {
  const [data, setData] = React.useState<any>(null);
  const [loading, setLoading] = React.useState(true);
  const [err, setErr] = React.useState('');

  const [slug, setSlug] = React.useState('');
  const [nama, setNama] = React.useState('');
  const [driver, setDriver] = React.useState('sqlite');
  const [tursoUrl, setTursoUrl] = React.useState('');
  const [tursoToken, setTursoToken] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);

  const [r2Cfg, setR2Cfg] = React.useState<any>(null);
  const [r2AccountId, setR2AccountId] = React.useState('');
  const [r2Bucket, setR2Bucket] = React.useState('');
  const [r2AccessKey, setR2AccessKey] = React.useState('');
  const [r2SecretKey, setR2SecretKey] = React.useState('');
  const [r2PublicUrl, setR2PublicUrl] = React.useState('');
  const [r2Submitting, setR2Submitting] = React.useState(false);

  const fetchTenants = async () => {
    try {
      const [resT, resR] = await Promise.all([
        fetch('/api/tenants', { credentials: 'same-origin' }),
        fetch('/api/infra/r2', { credentials: 'same-origin' }),
      ]);
      const jsonT = await resT.json().catch(() => ({}));
      const jsonR = await resR.json().catch(() => ({}));
      if (resT.status === 401 || resR.status === 401) { window.location.replace('/login'); return; }
      if (resT.status === 403 || resR.status === 403) { window.location.replace('/dashboard'); return; }
      if (!jsonT.success) { setErr(jsonT.message || 'Gagal memuat daftar tenant.'); return; }
      setData(jsonT);
      if (jsonR.success && jsonR.config) {
        setR2Cfg(jsonR.config);
        setR2AccountId(jsonR.config.R2_ACCOUNT_ID || '');
        setR2Bucket(jsonR.config.R2_BUCKET || '');
        setR2PublicUrl(jsonR.config.R2_PUBLIC_URL || '');
      }
    } catch {
      setErr('Tidak dapat menghubungi server.');
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => { fetchTenants(); }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !nama) { toast.error('Slug dan Nama wajib diisi.'); return; }
    setSubmitting(true);
    try {
      const res = await fetch('/api/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': window.location.origin },
        credentials: 'same-origin',
        body: JSON.stringify({ slug, nama, driver, turso_url: tursoUrl, turso_token: tursoToken }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) { toast.error(json.message || 'Gagal membuat tenant.'); return; }
      toast.success('Tenant berhasil dibuat.');
      setSlug(''); setNama(''); setDriver('sqlite'); setTursoUrl(''); setTursoToken('');
      fetchTenants();
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveR2 = async (e: React.FormEvent) => {
    e.preventDefault();
    setR2Submitting(true);
    try {
      const body: any = { R2_ACCOUNT_ID: r2AccountId, R2_BUCKET: r2Bucket, R2_PUBLIC_URL: r2PublicUrl };
      if (r2AccessKey) body.R2_ACCESS_KEY_ID = r2AccessKey;
      if (r2SecretKey) body.R2_SECRET_ACCESS_KEY = r2SecretKey;
      const res = await fetch('/api/infra/r2', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': window.location.origin },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) { toast.error(json.message || 'Gagal menyimpan R2.'); return; }
      toast.success('Konfigurasi R2 berhasil disimpan.');
      setR2AccessKey(''); setR2SecretKey('');
      if (json.config) setR2Cfg(json.config);
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setR2Submitting(false);
    }
  };

  const tenants = data?.tenants || [];

  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">SaaS Management</p>
        <h1 className="text-xl font-semibold sm:text-2xl">Manajemen Tenant & Infrastruktur</h1>
        <p className="text-sm text-muted-foreground">Kelola database terisolasi per tenant dan penyimpanan Cloudflare R2.</p>
      </div>

      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Tambah Tenant Baru</CardTitle>
            <CardDescription>Buat tenant baru dengan database SQLite lokal atau Turso terisolasi.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="slug">Slug (URL Subdomain / ID)</Label>
                  <Input id="slug" placeholder="misal: tenant1" value={slug} onChange={e => setSlug(e.target.value.toLowerCase())} required />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="nama">Nama Perusahaan / Client</Label>
                  <Input id="nama" placeholder="misal: PT Telekomunikasi" value={nama} onChange={e => setNama(e.target.value)} required />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="driver">Database Driver</Label>
                <Select value={driver} onValueChange={setDriver}>
                  <SelectTrigger id="driver"><SelectValue placeholder="Pilih driver" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="sqlite">SQLite Lokal (Direktori Terisolasi)</SelectItem>
                    <SelectItem value="turso">Turso Cloud Database</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {driver === 'turso' && (
                <div className="space-y-4 border p-4 rounded-lg bg-muted/30">
                  <div className="space-y-2">
                    <Label htmlFor="turso_url">Turso Database URL</Label>
                    <Input id="turso_url" placeholder="libsql://namadb-org.turso.io" value={tursoUrl} onChange={e => setTursoUrl(e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="turso_token">Turso Auth Token</Label>
                    <Input id="turso_token" type="password" placeholder="eyJhbGci..." value={tursoToken} onChange={e => setTursoToken(e.target.value)} />
                  </div>
                </div>
              )}

              <Button type="submit" disabled={submitting}>{submitting ? 'Memproses…' : 'Buat Tenant'}</Button>
            </form>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Konfigurasi Cloudflare R2 Storage</CardTitle>
            <CardDescription>
              Status: {r2Cfg?.aktif
                ? <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">Aktif</Badge>
                : <Badge variant="secondary">Belum Aktif</Badge>}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveR2} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="r2_account">R2 Account ID</Label>
                <Input id="r2_account" placeholder="Account ID Cloudflare" value={r2AccountId} onChange={e => setR2AccountId(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="r2_bucket">R2 Bucket Name</Label>
                <Input id="r2_bucket" placeholder="Nama bucket" value={r2Bucket} onChange={e => setR2Bucket(e.target.value)} />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="r2_access">Access Key ID</Label>
                  <Input id="r2_access" type="password" placeholder={r2Cfg?.R2_ACCESS_KEY_ID ? '•••••••• (tersimpan)' : 'Access Key ID'} value={r2AccessKey} onChange={e => setR2AccessKey(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="r2_secret">Secret Access Key</Label>
                  <Input id="r2_secret" type="password" placeholder={r2Cfg?.R2_SECRET_ACCESS_KEY ? '•••••••• (tersimpan)' : 'Secret Access Key'} value={r2SecretKey} onChange={e => setR2SecretKey(e.target.value)} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="r2_public">Public URL (Opsional)</Label>
                <Input id="r2_public" placeholder="https://pub-xxx.r2.dev" value={r2PublicUrl} onChange={e => setR2PublicUrl(e.target.value)} />
              </div>
              <Button type="submit" disabled={r2Submitting}>{r2Submitting ? 'Menyimpan…' : 'Simpan Konfigurasi R2'}</Button>
            </form>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Daftar Tenant Aktif</CardTitle>
          <CardDescription>{tenants.length} tenant terdaftar dalam sistem.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Memuat…</p>
          ) : tenants.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada tenant.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Slug</TableHead><TableHead>Nama</TableHead><TableHead>Driver</TableHead>
                    <TableHead>URL / Lokasi</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tenants.map((t: any) => (
                    <TableRow key={t.Slug}>
                      <TableCell className="font-mono font-medium">{t.Slug}</TableCell>
                      <TableCell>{t.Nama || '-'}</TableCell>
                      <TableCell><Badge variant={t.Driver === 'turso' ? 'default' : 'secondary'}>{t.Driver}</Badge></TableCell>
                      <TableCell className="font-mono text-xs max-w-[200px] truncate">{t.TursoURL || `data/tenants/${t.Slug}/gobill.sqlite`}</TableCell>
                      <TableCell>
                        {t.Aktif
                          ? <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">Aktif</Badge>
                          : <Badge variant="destructive">Nonaktif</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" onClick={() => {
                          navigator.clipboard.writeText(t.Slug);
                          toast.success(`Slug "${t.Slug}" disalin. Gunakan header X-Tenant-ID: ${t.Slug}`);
                        }}>Salin Slug</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
