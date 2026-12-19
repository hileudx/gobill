// @ts-nocheck
// Helper request terpusat untuk API client.
// - Credentials same-origin eksplisit.
// - 401 pada endpoint terproteksi langsung mengarahkan ke /login (sekali).
// - Endpoint auth (/api/auth/*) dan public-settings tidak di-redirect agar
//   kegagalan login/logout bisa ditampilkan oleh form terkait.

let redirectingToLogin = false;

function endpointPath(input: RequestInfo | URL): string {
  try {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(raw, window.location.origin).pathname;
  } catch {
    return '';
  }
}

export function redirectToLogin(): void {
  if (redirectingToLogin) return;
  redirectingToLogin = true;
  window.location.replace('/login');
}

export async function apiFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(input, { credentials: 'same-origin', ...init });
  const path = endpointPath(input);
  const skipRedirect = path.startsWith('/api/auth/') || path === '/api/public-settings';
  if (res.status === 401 && !skipRedirect) redirectToLogin();
  return res;
}

export type SessionProbe =
  | { status: 'authenticated'; data: any }
  | { status: 'unauthenticated' }
  | { status: 'unavailable'; message: string };

// probeSession: bedakan sesi tidak valid (401) dari server/DB tidak tersedia.
export async function probeSession(): Promise<SessionProbe> {
  try {
    const res = await fetch('/api/me', { credentials: 'same-origin' });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data && data.success && data.user) {
      return { status: 'authenticated', data };
    }
    if (res.status === 401) return { status: 'unauthenticated' };
    return {
      status: 'unavailable',
      message:
        (data && data.message) ||
        (res.status === 503 ? 'Server sibuk, silakan coba lagi.' : 'Gagal memeriksa sesi.'),
    };
  } catch {
    return { status: 'unavailable', message: 'Tidak dapat menghubungi server.' };
  }
}
