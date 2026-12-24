"use client";

// Batas error global: tampilkan pesan Bahasa Indonesia yang aman
// (detail error tidak dibocorkan ke pengguna) + tombol coba lagi.
export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Terjadi kesalahan</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Halaman gagal dimuat. Coba lagi; bila tetap gagal, periksa koneksi
        lalu hubungi admin. Data yang sudah tersimpan tidak hilang.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Coba lagi
        </button>
        <a
          href="/dashboard"
          className="rounded-md border px-4 py-2 text-sm font-medium"
        >
          Ke dashboard
        </a>
      </div>
    </main>
  );
}
