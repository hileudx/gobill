// Indikator muat global sederhana (Bahasa Indonesia).
export default function LoadingPage() {
  return (
    <main
      className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
      <p className="text-sm text-muted-foreground">Memuat…</p>
    </main>
  );
}
