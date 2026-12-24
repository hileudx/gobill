// Halaman 404 sederhana (Bahasa Indonesia).
export default function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Halaman tidak ditemukan</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Alamat yang dibuka tidak ada atau sudah dipindahkan. Periksa kembali
        tautannya, atau kembali ke dashboard.
      </p>
      <a
        href="/dashboard"
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
      >
        Ke dashboard
      </a>
    </main>
  );
}
