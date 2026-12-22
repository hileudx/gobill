"use client";
import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { useRouter } from '@/lib/router';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';

export async function apiPost(url: string, body: any) {
  const res = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function FormError({ error }: { error?: string }) {
  if (!error) return null;
  return <p className="text-sm text-destructive">{error}</p>;
}

export function SubmitButton({ pending, busy, children, ...props }: any) {
  const loading = pending || busy;
  return <Button {...props} disabled={loading || props.disabled}>{loading ? <Loader2 className="animate-spin" /> : null}{children}</Button>;
}

export function useAction() {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  async function run(fn: () => Promise<{ ok: boolean; data: any }>, okMsg?: string) {
    setPending(true);
    try {
      const { ok, data } = await fn();
      if (!ok || data.success === false) { toast.error(data.message || 'Gagal'); return false; }
      if (okMsg || data.message) toast.success(okMsg || data.message);
      refreshPage();
      return true;
    } catch (e: any) { toast.error(e.message || 'Gagal'); return false; }
    finally { setPending(false); }
  }
  return { pending, run };
}

export function PageHead({ eyebrow, title, desc, children }: any) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        {eyebrow ? <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{eyebrow}</p> : null}
        <h1 className="text-2xl font-semibold">{title}</h1>
        {desc ? <p className="text-sm text-muted-foreground">{desc}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function EmptyState({ children }: any) {
  return <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{children}</div>;
}
