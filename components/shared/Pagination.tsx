// @ts-nocheck
import Link from 'next/link';

const BTN = "inline-flex items-center justify-center rounded-md border px-3 h-8 text-sm font-medium bg-background hover:bg-accent disabled:pointer-events-none disabled:opacity-50";
const BTN_ACTIVE = "bg-primary text-primary-foreground hover:bg-primary/90 border-primary";

// buildUrl(page) -> href string. Server-rendered: prev/next + nomor halaman (window 2) + "x–y dari z".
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
  return (
    <nav className="flex flex-wrap items-center justify-between gap-2 pt-4" aria-label="Navigasi halaman">
      <p className="text-sm text-muted-foreground">Menampilkan {from}–{to} dari {total}</p>
      <div className="flex items-center gap-1">
        {page > 1 ? <Link className={BTN} href={buildHref(page - 1)} rel="prev">&laquo; Sebelumnya</Link> : <span className={BTN + " opacity-50 pointer-events-none"} aria-disabled="true">&laquo; Sebelumnya</span>}
        {nums[0] > 1 ? <><Link className={BTN} href={buildHref(1)}>1</Link><span className="px-1 text-muted-foreground">…</span></> : null}
        {nums.map(p => p === page
          ? <span key={p} className={BTN + " " + BTN_ACTIVE} aria-current="page">{p}</span>
          : <Link key={p} className={BTN} href={buildHref(p)}>{p}</Link>)}
        {nums[nums.length - 1] < totalPages ? <><span className="px-1 text-muted-foreground">…</span><Link className={BTN} href={buildHref(totalPages)}>{totalPages}</Link></> : null}
        {page < totalPages ? <Link className={BTN} href={buildHref(page + 1)} rel="next">Berikutnya &raquo;</Link> : <span className={BTN + " opacity-50 pointer-events-none"} aria-disabled="true">Berikutnya &raquo;</span>}
      </div>
    </nav>
  );
}
