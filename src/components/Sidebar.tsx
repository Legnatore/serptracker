import {
  Activity,
  DatabaseBackup,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  TrendingUp,
  X,
} from 'lucide-react';
import type { DashboardData, NavSection } from '../types';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  dashboard: DashboardData | null;
  apiOnline: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  description: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: 'dashboard',
    label: 'Dashboard Global',
    description: 'Visibilidad y tendencias',
    icon: LayoutDashboard,
  },
  {
    id: 'projects',
    label: 'Proyectos',
    description: 'Dominios y keywords',
    icon: FolderKanban,
  },
  {
    id: 'apis',
    label: 'Gestión de APIs y GSC',
    description: 'Pool gratuito y Search Console',
    icon: KeyRound,
  },
  {
    id: 'backup',
    label: 'Exportar / Backup',
    description: 'CSV, JSON y SQLite',
    icon: DatabaseBackup,
  },
];

export function Sidebar({
  activeSection,
  onSelectSection,
  dashboard,
  apiOnline,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const quotaTotal = dashboard?.kpis.quota_total ?? 0;
  const quotaUsed = dashboard?.kpis.quota_used ?? 0;
  const quotaPct = quotaTotal > 0 ? Math.min(100, Math.round((quotaUsed / quotaTotal) * 100)) : 0;

  const sidebarContent = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200 dark:bg-slate-900 dark:border-slate-800">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 h-16 border-b border-slate-200/80 dark:border-slate-800">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-600 text-white shadow-sm">
            <TrendingUp className="h-5 w-5" strokeWidth={2.25} />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              SERPTracker Pro
            </div>
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Zero-Proxy Rank Engine
            </div>
          </div>
        </div>
        <button
          id="btn-close-mobile-sidebar"
          type="button"
          onClick={onCloseMobile}
          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800 lg:hidden dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          aria-label="Cerrar menú lateral"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Navegación principal">
        <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
          Workspace SEO
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              id={`nav-${item.id}`}
              type="button"
              onClick={() => {
                onSelectSection(item.id);
                onCloseMobile();
              }}
              className={`group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-all duration-150 ${
                isActive
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                  : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
              }`}
            >
              <Icon
                className={`h-4.5 w-4.5 shrink-0 transition-colors ${
                  isActive
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-slate-400 group-hover:text-slate-600 dark:text-slate-500 dark:group-hover:text-slate-300'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium leading-tight truncate">{item.label}</div>
                <div
                  className={`text-[11px] truncate mt-0.5 ${
                    isActive
                      ? 'text-emerald-600/80 dark:text-emerald-400/75'
                      : 'text-slate-400 dark:text-slate-500'
                  }`}
                >
                  {item.description}
                </div>
              </div>
              {isActive && (
                <span className="h-5 w-1 rounded-full bg-emerald-600 dark:bg-emerald-400" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Quota & Engine Status */}
      <div className="p-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
        <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70 dark:bg-slate-950/60 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs mb-1.5">
            <span className="font-medium text-slate-700 dark:text-slate-300">Cuota SERP / mes</span>
            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {quotaUsed.toLocaleString('es-ES')} / {quotaTotal.toLocaleString('es-ES')}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                quotaPct >= 85
                  ? 'bg-rose-500'
                  : quotaPct >= 60
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${quotaPct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>{dashboard?.kpis.active_providers ?? 0} APIs activas</span>
            <span>{dashboard?.kpis.gsc_connected ? 'GSC conectado' : 'GSC pendiente'}</span>
          </div>
        </div>

        <div className="flex items-center justify-between px-1 text-xs">
          <div className="flex items-center gap-2 text-slate-500 dark:text-slate-400">
            <Activity className="h-3.5 w-3.5" />
            <span>API :3001</span>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${
              apiOnline
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${apiOnline ? 'bg-emerald-500' : 'bg-rose-500'}`}
            />
            {apiOnline ? 'SQLite OK' : 'Offline'}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-64">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  );
}
