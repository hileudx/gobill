// @ts-nocheck
import * as React from 'react';
import { Link } from '@/lib/router';

// Nama pelanggan sebagai tautan ke halaman detail, hanya bila ID pelanggan
// benar-benar tersedia dari data. Tanpa ID tampil teks biasa (bukan link
// palsu). `id` boleh berasal dari customer_id maupun id baris pelanggan.
export default function CustomerNameLink({ id, name, className }: any) {
  const label = name || '-';
  const validId = id != null && id !== '' && Number(id) > 0;
  if (!validId) return <span className={className}>{label}</span>;
  return (
    <Link
      to={'/customers/detail?id=' + id}
      title={'Lihat detail pelanggan ' + label}
      className={
        'font-medium text-primary underline-offset-4 hover:underline ' + (className || '')
      }
    >
      {label}
    </Link>
  );
}
