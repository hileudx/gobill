// Pengganti minimal next-themes untuk migrasi Vite.
// API yang dipakai kode lama: ThemeProvider(attribute, defaultTheme, enableSystem, storageKey, disableTransitionOnChange),
// useTheme() -> { theme, resolvedTheme, setTheme }. Perilaku: class 'dark' di <html>, key 'gobill-theme'.
import * as React from 'react';

type ThemeCtx = { theme: string; resolvedTheme?: string; setTheme: (t: string) => void };
const Ctx = React.createContext<ThemeCtx>({ theme: 'system', resolvedTheme: undefined, setTheme: () => {} });
export const useTheme = () => React.useContext(Ctx);

function apply(theme: string) {
  const dark = theme === 'dark' || ((theme === 'system' || !theme) && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
  return dark ? 'dark' : 'light';
}

export function ThemeProvider({
  children,
  attribute = 'class',
  defaultTheme = 'system',
  enableSystem = true,
  storageKey = 'gobill-theme',
  disableTransitionOnChange = false,
}: any) {
  const [theme, setThemeState] = React.useState<string>(() => {
    try { return localStorage.getItem(storageKey) || defaultTheme; } catch { return defaultTheme; }
  });
  const [resolvedTheme, setResolvedTheme] = React.useState<string | undefined>(undefined);

  const setTheme = React.useCallback((t: string) => {
    setThemeState(t);
    try { localStorage.setItem(storageKey, t); } catch {}
  }, [storageKey]);

  React.useEffect(() => {
    let cleanup: (() => void) | undefined;
    const run = () => setResolvedTheme(apply(theme));
    if (attribute === 'class') {
      run();
      if (enableSystem && (theme === 'system')) {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const on = () => run();
        mq.addEventListener('change', on);
        cleanup = () => mq.removeEventListener('change', on);
      }
    }
    void disableTransitionOnChange;
    return cleanup;
  }, [theme, attribute, enableSystem, disableTransitionOnChange]);

  const value = React.useMemo<ThemeCtx>(() => ({ theme, resolvedTheme: resolvedTheme ?? (theme === 'dark' ? 'dark' : theme === 'light' ? 'light' : undefined), setTheme }), [theme, resolvedTheme, setTheme]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
