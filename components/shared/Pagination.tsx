// @ts-nocheck
import { Link } from '@/lib/router';

const BTN = "inline-flex min-h-11 min-w-11 items-center justify-center whitespace-nowrap rounded-md border px-3 text-sm font-medium bg-background hover:bg-accent disabled:pointer-events-none disabled:opacity-50 sm:h-8 sm:min-h-0 sm:min-w-0";
const BTN_ACTIVE = "bg-primary text-primary-foreground hover:bg-primary/90 border-primary";
const DISABLED = BTN + " opacity-50 pointer-events-none";

// Server-rendered: prev/next + nomor halaman (window 2) + "x–y dari z".
// Mobile (<sm): info baris 1, lalu Sebelumnya | Hal.x/y | Berikutnya satu baris penuh; nomor halaman hanya sm+.
export default function Pagination({ basePath, params = {}, page, perPage, total }: any) {
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  if (totalPages <= 1) return null;
  const buildHref = (p: number) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== '' && v != null) qs.set(k, String(v));
    if (p > 1) qs.set('page', String(p));
    return qs.toString() ? `${basePath}?${qs.toString()}` : basePath;
  };
  const from = (page - 1) * perPage + 1;
  const to = Math.min(total, page * perPage);
  const nums: number[] = [];
  for (let p = Math.max(1, page - 2); p <= Math.min(totalPages, page + 2); p++) nums.push(p);
  const pageLink = (p: number, label: any, rel?: string) => <Link key={p} className={BTN} to={buildHref(p)} aria-label={rel === 'prev' ? 'Halaman sebelumnya' : rel === 'next' ? 'Halaman berikutnya' : `Halaman ${p}`} {...(rel ? { rel } : {})}>{label}</Link>;
  const prevBtn = page > 1 ? pageLink(page - 1, '\u00AB Sebelumnya', 'prev') : <span key="prev" className={DISABLED} aria-disabled="true">{'\u00AB Sebelumnya'}</span>;
  const nextBtn = page < totalPages ? pageLink(page + 1, 'Berikutnya \u00BB', 'next') : <span key="next" className={DISABLED} aria-disabled="true">{'Berikutnya \u00BB'}</span>;
  return (
    <nav className="flex flex-col gap-2 pt-4 sm:flex-row sm:items-center sm:justify-between" aria-label="Navigasi halaman">
      <p className="text-center text-sm text-muted-foreground sm:text-left">Menampilkan {from}–{to} dari {total}</p>
      {/* Mobile: prev | Hal x/y | next (satu baris penuh) */}
      <div className="flex items-center gap-2 sm:hidden">
        {page > 1 ? pageLink(page - 1, '\u00AB Sebelumnya', 'prev') : <span className={DISABLED} aria-disabled="true">{'\u00AB Sebelumnya'}</span>}
        <span className="flex-1 text-center text-sm font-medium" aria-current="page">Hal. {page} / {totalPages}</span>
        {page < totalPages ? pageLink(page + 1, 'Berikutnya \u00BB', 'next') : <span className={DISABLED} aria-disabled="true">{'Berikutnya \u00BB'}</span>}
      </div>
      {/* sm+: daftar nomor halaman lengkap */}
      <div className="hidden items-center gap-1 sm:flex">
        {prevBtn}
        {nums[0] > 1 ? <>{pageLink(1, '1')}<span className="px-1 text-muted-foreground">…</span></> : null}
        {nums.map(p => p === page
          ? <span key={p} className={BTN + " " + BTN_ACTIVE} aria-current="page" aria-label={`Halaman ${p}, halaman saat ini`}>{p}</span>
          : pageLink(p, p))}
        {nums[nums.length - 1] < totalPages ? <><span className="px-1 text-muted-foreground">…</span>{pageLink(totalPages, totalPages)}</> : null}
        {nextBtn}
      </div>
    </nav>
  );
}
