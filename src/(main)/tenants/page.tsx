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

  const fetchTenants = async () => {
    try {
      const res = await fetch('/api/tenants', { credentials: 'same-origin' });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) { window.location.replace('/login'); return; }
      if (res.status === 403) { window.location.replace('/dashboard'); return; }
      if (!json.success) { setErr(json.message || 'Gagal memuat daftar tenant.'); return; }
      setData(json);
    } catch {
      setErr('Tidak dapat menghubungi server.');
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    fetchTenants();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!slug || !nama) {
      toast.error('Slug dan Nama wajib diisi.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Origin': window.location.origin },
        credentials: 'same-origin',
        body: JSON.stringify({ slug, nama, driver, turso_url: tursoUrl, turso_token: tursoToken }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        toast.error(json.message || 'Gagal membuat tenant.');
        return;
      }
      toast.success('Tenant berhasil dibuat.');
      setSlug('');
      setNama('');
      setDriver('sqlite');
      setTursoUrl('');
      setTursoToken('');
      fetchTenants();
    } catch {
      toast.error('Gagal terhubung ke server.');
    } finally {
      setSubmitting(false);
    }
  };

  const tenants = data?.tenants || [];

  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">SaaS Management</p>
        <h1 className="text-xl font-semibold sm:text-2xl">Manajemen Tenant</h1>
        <p className="text-sm text-muted-foreground">Kelola database/schema terisolasi per tenant pada domain tunggal GoBill.</p>
      </div>

      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Tambah Tenant Baru</CardTitle>
          <CardDescription>Buat tenant baru dengan database SQLite lokal atau Turso terisolasi.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreate} className="space-y-4 max-w-xl">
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
                <SelectTrigger id="driver">
                  <SelectValue placeholder="Pilih driver" />
                </SelectTrigger>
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

            <Button type="submit" disabled={submitting}>
              {submitting ? 'Memproses…' : 'Buat Tenant'}
            </Button>
          </form>
        </CardContent>
      </Card>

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
                    <TableHead>Slug</TableHead>
                    <TableHead>Nama</TableHead>
                    <TableHead>Driver</TableHead>
                    <TableHead>URL / Lokasi</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {tenants.map((t: any) => (
                    <TableRow key={t.Slug}>
                      <TableCell className="font-mono font-medium">{t.Slug}</TableCell>
                      <TableCell>{t.Nama || '-'}</TableCell>
                      <TableCell>
                        <Badge variant={t.Driver === 'turso' ? 'default' : 'secondary'}>{t.Driver}</Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs max-w-[200px] truncate">{t.TursoURL || `data/tenants/${t.Slug}/gobill.sqlite`}</TableCell>
                      <TableCell>
                        {t.Aktif ? <Badge variant="outline" className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20">Aktif</Badge> : <Badge variant="destructive">Nonaktif</Badge>}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button variant="outline" size="sm" onClick={() => {
                          // Buka tenant di tab baru dengan header/cookie tenant lewat header via localStorage/fetch atau header X-Tenant-ID jika didukung,
                          // atau arahkan dengan set header / cookie via query parameter khusus / header fetch.
                          navigator.clipboard.writeText(t.Slug);
                          toast.success(`Slug "${t.Slug}" disalin. Gunakan header X-Tenant-ID: ${t.Slug} atau subdomains.`);
                        }}>
                          Salin Slug
                        </Button>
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
