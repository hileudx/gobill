"use client";
// @ts-nocheck
import * as React from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/client/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from 'lucide-react';

export default function ProfileForms({ user }: any) {
  const [b, setB] = React.useState(false);
  const [pw, setPw] = React.useState({ old_password: '', new_password: '', confirm_password: '' });
  const setP = (k: string, v: string) => setPw((s: any) => ({ ...s, [k]: v }));

  async function savePw(e: any) {
    e.preventDefault();
    if (pw.new_password.length < 10) {
      toast.error('Password baru minimal 10 karakter.');
      return;
    }
    if (pw.new_password !== pw.confirm_password) {
      toast.error('Konfirmasi password baru tidak cocok.');
      return;
    }
    setB(true);
    try {
      const r = await apiFetch('/api/profile/password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pw),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) {
        toast.error(d.message || 'Gagal mengganti password.');
        return;
      }
      toast.success('Password berhasil diperbarui. Sesi di perangkat lain telah dikeluarkan.');
      setPw({ old_password: '', new_password: '', confirm_password: '' });
    } catch {
      toast.error('Gagal menghubungi server.');
    } finally {
      setB(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Ubah Password</CardTitle>
          <CardDescription>{user.name} ({user.username})</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={savePw} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="pf-old">Password Lama</Label>
              <Input id="pf-old" type="password" autoComplete="current-password" value={pw.old_password} onChange={e => setP('old_password', e.target.value)} required />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-new">Password Baru</Label>
              <Input id="pf-new" type="password" autoComplete="new-password" value={pw.new_password} onChange={e => setP('new_password', e.target.value)} required minLength={10} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pf-conf">Konfirmasi Password Baru</Label>
              <Input id="pf-conf" type="password" autoComplete="new-password" value={pw.confirm_password} onChange={e => setP('confirm_password', e.target.value)} required minLength={10} />
            </div>
            <Button type="submit" disabled={b}>{b ? <Loader2 className="animate-spin" /> : null}Ubah Password</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
