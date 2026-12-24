"use client";
// @ts-nocheck
import * as React from 'react';
import { cn } from 'cn';

// Mode kepadatan tabel pilihan pengguna, tersimpan di localStorage
// (kunci `gobill:density`: "nyaman" | "padat") dan berlaku lintas halaman
// tabel yang memakainya (minimal Tagihan & Pelanggan). Perubahan disiarkan
// lewat event kustom agar toggle lain di halaman yang sama ikut sinkron,
// dan event `storage` agar tab lain ikut berubah.
export const DENSITY_KEY = 'gobill:density';
const DENSITY_EVENT = 'gobill:density-change';

export function useTableDensity(): [string, (v: string) => void] {
  const [density, setDensityState] = React.useState('nyaman');
  React.useEffect(() => {
    const read = () => {
      try {
        const v = window.localStorage.getItem(DENSITY_KEY);
        if (v === 'padat' || v === 'nyaman') setDensityState(v);
      } catch {}
    };
    read();
    window.addEventListener(DENSITY_EVENT, read);
    window.addEventListener('storage', read);
    return () => {
      window.removeEventListener(DENSITY_EVENT, read);
      window.removeEventListener('storage', read);
    };
  }, []);
  const setDensity = React.useCallback((v: string) => {
    const next = v === 'padat' ? 'padat' : 'nyaman';
    setDensityState(next);
    try {
      window.localStorage.setItem(DENSITY_KEY, next);
      window.dispatchEvent(new Event(DENSITY_EVENT));
    } catch {}
  }, []);
  return [density, setDensity];
}

// Kelas tambahan untuk <Table>: mode padat mengecilkan padding sel/header.
// Selektor keturunan ([&_td]) menang atas padding bawaan TableCell/TableHead.
export function densityTableClass(density: string) {
  return density === 'padat'
    ? '[&_td]:px-3 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-3'
    : '';
}

// Kolom Aksi menempel di kanan saat tabel digeser horizontal (desktop).
// Latar bg-card agar isi kolom lain tidak tembus di bawahnya, bayangan
// tipis di sisi kiri sebagai penanda batas geser.
export const STICKY_ACTION_HEAD =
  'sticky right-0 z-20 bg-card text-right shadow-[-12px_0_12px_-12px_rgba(16,24,40,0.35)]';
export const STICKY_ACTION_CELL =
  'sticky right-0 z-10 bg-card shadow-[-12px_0_12px_-12px_rgba(16,24,40,0.35)]';

export function DensityToggle({ density, onChange, className }: any) {
  const opts = [
    { v: 'nyaman', l: 'Nyaman' },
    { v: 'padat', l: 'Padat' },
  ];
  return (
    <div
      className={cn('hidden items-center gap-1 md:inline-flex', className)}
      role="group"
      aria-label="Kepadatan tabel"
    >
      <span className="mr-1 text-xs text-muted-foreground">Kepadatan</span>
      <div className="inline-flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-0.5 dark:border-gray-800 dark:bg-white/3">
        {opts.map((o) => (
          <button
            key={o.v}
            type="button"
            aria-pressed={density === o.v}
            title={o.v === 'padat' ? 'Baris tabel lebih rapat' : 'Baris tabel lebih lega'}
            onClick={() => onChange(o.v)}
            className={cn(
              'inline-flex min-h-8 items-center rounded-md px-2.5 text-xs font-medium transition-colors',
              density === o.v
                ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white'
                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white',
            )}
          >
            {o.l}
          </button>
        ))}
      </div>
    </div>
  );
}
