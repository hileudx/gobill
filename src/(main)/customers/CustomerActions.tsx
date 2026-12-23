// @ts-nocheck
import * as React from 'react';
import { Eye } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function CustomerActions({ row }: any) {
  return (
    <div className="flex items-center justify-end gap-1">
      <Button size="icon-sm" variant="outline" asChild title="Detail pelanggan" aria-label={'Detail pelanggan ' + (row.nama_pelanggan || row.id)}><a href={'/customers/detail?id=' + row.id}><Eye className="h-4 w-4" /></a></Button>
    </div>
  );
}

