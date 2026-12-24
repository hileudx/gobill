"use client";
// @ts-nocheck
import * as React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Tombol "+ Tambah ..." di header halaman + dialog berisi form tambah yang
// sama seperti form terbuka lama. Children adalah fungsi ({ close }) agar
// form bisa menutup dialog setelah submit sukses (daftar disegarkan form
// lewat refreshPage seperti sebelumnya). Dialog bisa digeser isinya
// (max-h + overflow) untuk form panjang seperti Pengguna.
export default function AddDialog({ buttonLabel, title, description, contentClassName, children }: any) {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  return (
    <>
      <Button type="button" onClick={() => setOpen(true)}>
        <Plus className="h-4 w-4" />
        {buttonLabel}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={'max-h-[90dvh] overflow-y-auto sm:max-w-2xl ' + (contentClassName || '')}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>
          {open ? (typeof children === 'function' ? children({ close }) : children) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
