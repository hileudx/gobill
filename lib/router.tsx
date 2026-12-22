'use client';

import NextLink from 'next/link';
import { usePathname, useRouter as useNextRouter, useSearchParams as useNextSearchParams } from 'next/navigation';
import * as React from 'react';

export function useRouter() {
  const nav = useNextRouter();
  return {
    push: (p: string) => nav.push(p),
    replace: (p: string) => nav.replace(p),
    back: () => nav.back(),
    refresh: () => nav.refresh(),
    prefetch: (p: string) => nav.prefetch(p),
  };
}

export function useSearchParams() {
  const params = useNextSearchParams();
  const router = useNextRouter();
  const pathname = usePathname();
  const setSearchParams = React.useCallback((next: any) => {
    const current = typeof next === 'function' ? next(new URLSearchParams(params?.toString() || '')) : next;
    const qs = current instanceof URLSearchParams ? current.toString() : new URLSearchParams(current || {}).toString();
    router.replace(pathname + (qs ? `?${qs}` : ''));
  }, [params, pathname, router]);
  return [params ?? new URLSearchParams(), setSearchParams] as unknown as [URLSearchParams, (next: any) => void];
}

export function useLocation() {
  const pathname = usePathname();
  return { pathname, search: typeof window !== 'undefined' ? window.location.search : '' };
}

type LinkProps = Omit<React.ComponentProps<typeof NextLink>, 'href'> & {
  to?: string;
  href?: string;
};

export function Link({ to, href, ...props }: LinkProps) {
  return <NextLink href={(to ?? href ?? '#') as any} {...props} />;
}

export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  const router = useNextRouter();
  React.useEffect(() => {
    if (replace) router.replace(to);
    else router.push(to);
  }, [router, to, replace]);
  return null;
}
