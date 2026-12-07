import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';

type Theme = 'light' | 'dark';
const themeKey = 'cw_b_site:theme';

export function initializeTheme(): Theme {
  let saved: string | null = null;
  try { saved = localStorage.getItem(themeKey); } catch { /* Browser storage is optional. */ }
  const theme = saved === 'dark' || saved === 'light' ? saved
    : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  return theme;
}

export function ThemeToggle({ initial }: { initial: Theme }) {
  const [theme, setTheme] = useState(initial);
  const icon = theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />;
  return <button className="icon-button theme-toggle" type="button"
    aria-label={theme === 'dark' ? '라이트 모드' : '다크 모드'}
    onClick={() => {
      const next = theme === 'dark' ? 'light' : 'dark';
      setTheme(next);
      document.documentElement.dataset.theme = next;
      try { localStorage.setItem(themeKey, next); } catch { /* Browser storage is optional. */ }
    }}>{icon}</button>;
}
