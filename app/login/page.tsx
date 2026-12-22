'use client';
import LoginPageInner from '@/src/(auth)/login/page';
export default function LoginPage() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-muted/40 p-4">
      <LoginPageInner />
    </div>
  );
}
