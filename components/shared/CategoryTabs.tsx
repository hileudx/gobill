"use client";
// @ts-nocheck
import { Link } from '@/lib/router';
import { cn } from 'cn';

// Tab kategori berupa tautan navigasi (sinkron dengan URL query yang sama
// dengan menu sidebar), bukan tab panel: kategori aktif ditandai
// aria-current="page" dan href dibangun pemanggil dengan mempertahankan
// parameter pencarian/filter lain.
export default function CategoryTabs({ label, items }: any) {
  return (
    <nav aria-label={label} className="overflow-x-auto">
      <div className="inline-flex min-w-full gap-1 rounded-xl border border-gray-200 bg-gray-50 p-1 sm:min-w-0 dark:border-gray-800 dark:bg-white/3">
        {items.map((it: any) => (
          <Link
            key={it.href + it.label}
            to={it.href}
            aria-current={it.active ? 'page' : undefined}
            className={cn(
              'inline-flex min-h-10 flex-1 items-center justify-center rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-colors sm:flex-none sm:px-4',
              it.active
                ? 'bg-white text-gray-900 shadow-theme-xs dark:bg-gray-800 dark:text-white'
                : 'text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-white',
            )}
          >
            {it.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
