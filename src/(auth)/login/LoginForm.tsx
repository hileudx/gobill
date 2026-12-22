"use client";
import { apiFetch } from '@/lib/client/api';
import { useState } from 'react';
import { useRouter } from '@/lib/router';
import { toast } from 'sonner';
import { Receipt, KeyRound, Loader2, User } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

export default function LoginForm({ appName, appLogo }: { appName: string; appLogo: string }) {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) { toast.error(data.message || 'Login gagal'); return; }
      toast.success('Berhasil masuk');
      router.push('/dashboard');
    } catch { toast.error('Tidak dapat menghubungi server'); }
    finally { setLoading(false); }
  }
  return (
    <Card className="w-full max-w-sm shadow-lg">
      <CardHeader className="text-center items-center">
        {appLogo ? <img src={appLogo} alt={appName} className="h-14 w-auto max-w-[80%] object-contain mb-2" /> : <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Receipt className="h-6 w-6" /></div>}
        <CardTitle className="font-heading text-2xl">{appName}</CardTitle>
        <CardDescription>Masuk untuk mengelola billing & pelanggan</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            <div className="relative"><User className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input id="username" name="username" autoComplete="username" placeholder="Username" value={username} onChange={(e) => setUsername(e.target.value)} required className="pl-9" /></div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <div className="relative"><KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input id="password" name="password" type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} required className="pl-9" /></div>
          </div>
          <Button type="submit" className="w-full" disabled={loading}>{loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}{loading ? 'Memproses...' : 'Masuk'}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
