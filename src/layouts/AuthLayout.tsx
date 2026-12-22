import * as React from 'react';

export default function AuthLayout({ children }: { children?: React.ReactNode }) {
  return <div className="min-h-screen flex items-center justify-center bg-muted/40 p-4">{children}</div>;
}
