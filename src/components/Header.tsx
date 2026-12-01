import { Menu, Moon, RefreshCw, Sun } from 'lucide-react';
import type { NavSection } from '../types';

interface HeaderProps {
  activeSection: NavSection;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onOpenMobileMenu: () => void;
}

const SECTION_META: Record<NavSection, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard Global',
    subtitle: 'Resumen de visibilidad orgánica, distribución SERP y consumo del pool gratuito.',
  },
  projects: {
    title: 'Proyectos y Keywords',
    subtitle: 'Gestiona tus dominios, ubicaciones de Google, frecuencias de rastreo y palabras clave.',
  },
  apis: {
    title: 'Gestión de APIs y GSC',
    subtitle: 'Configura la rotación sin proxies (Cloro, Serpstack, ScraperAPI, Scrapingdog) y Google Search Console.',
  },
  backup: {
    title: 'Exportar / Backup',
    subtitle: 'Descarga tus históricos en CSV/JSON o realiza una copia completa de la base de datos SQLite.',
  },
};

export function Header({
  activeSection,
  theme,
  onToggleTheme,
  onRefresh,
  refreshing,
  onOpenMobileMenu,
}: HeaderProps) {
  const meta = SECTION_META[activeSection];

  return (
    <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md sm:px-6 lg:px-8 dark:border-slate-800 dark:bg-slate-900/85">
      <div className="flex items-center gap-3 min-w-0">
        <button
          id="btn-open-mobile-sidebar"
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
          aria-label="Abrir menú lateral"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="min-w-0">
          <h1 className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 truncate dark:text-slate-100">
            {meta.title}
          </h1>
          <p className="hidden sm:block text-xs text-slate-500 truncate dark:text-slate-400">
            {meta.subtitle}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <button
          id="btn-refresh-data"
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80"
          title="Sincronizar con SQLite"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span className="hidden sm:inline">Actualizar</span>
        </button>

        <button
          id="btn-toggle-theme"
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-2xs transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700/80"
          aria-label={theme === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
        >
          {theme === 'dark' ? (
            <>
              <Sun className="h-3.5 w-3.5 text-amber-400" />
              <span className="hidden sm:inline">Claro</span>
            </>
          ) : (
            <>
              <Moon className="h-3.5 w-3.5 text-slate-600" />
              <span className="hidden sm:inline">Oscuro</span>
            </>
          )}
        </button>
      </div>
    </header>
  );
}
