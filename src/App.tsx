import { useCallback, useEffect, useState } from 'react';
import { Header } from './components/Header';
import { Sidebar } from './components/Sidebar';
import { api } from './lib/api';
import type {
  ApiProvider,
  DashboardData,
  GscCredentialsStatus,
  HealthResponse,
  NavSection,
  Project,
} from './types';
import { ApiGscView } from './views/ApiGscView';
import { DashboardView } from './views/DashboardView';
import { ExportBackupView } from './views/ExportBackupView';
import { ProjectsView } from './views/ProjectsView';

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('serptracker_theme');
  if (stored === 'dark' || stored === 'light') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialOAuthNotice(): { type: 'success' | 'error'; message: string } | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const gscParam = params.get('gsc');
  if (gscParam !== 'connected' && gscParam !== 'error') return null;
  const message =
    params.get('message') ||
    (gscParam === 'connected'
      ? 'Google Search Console conectado correctamente.'
      : 'Error al conectar con Google Search Console.');
  return { type: gscParam === 'connected' ? 'success' : 'error', message };
}

export function App() {
  const [oauthNotice, setOauthNotice] = useState(getInitialOAuthNotice);
  const [activeSection, setActiveSection] = useState<NavSection>(() =>
    getInitialOAuthNotice() ? 'apis' : 'dashboard',
  );
  const [theme, setTheme] = useState<'light' | 'dark'>(getInitialTheme);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [providers, setProviders] = useState<ApiProvider[]>([]);
  const [gscStatus, setGscStatus] = useState<GscCredentialsStatus | null>(null);
  const [apiOnline, setApiOnline] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (oauthNotice && window.location.search.includes('gsc=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [oauthNotice]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('serptracker_theme', theme);
  }, [theme]);

  const applySnapshot = useCallback(
    ([healthRes, dashboardRes, projectsRes, providersRes, gscRes]: [
      HealthResponse,
      DashboardData,
      Project[],
      ApiProvider[],
      GscCredentialsStatus,
    ]) => {
      setHealth(healthRes);
      setDashboard(dashboardRes);
      setProjects(projectsRes);
      setProviders(providersRes);
      setGscStatus(gscRes);
      setApiOnline(true);
    },
    [],
  );

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const snapshot = await Promise.all([
        api.getHealth(),
        api.getDashboard(),
        api.getProjects(),
        api.getProviders(),
        api.getGscCredentials(),
      ]);
      applySnapshot(snapshot);
    } catch {
      setApiOnline(false);
    } finally {
      setRefreshing(false);
    }
  }, [applySnapshot]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.getHealth(),
      api.getDashboard(),
      api.getProjects(),
      api.getProviders(),
      api.getGscCredentials(),
    ])
      .then((snapshot) => {
        if (!cancelled) applySnapshot(snapshot);
      })
      .catch(() => {
        if (!cancelled) setApiOnline(false);
      });
    return () => {
      cancelled = true;
    };
  }, [applySnapshot]);

  return (
    <div
      id="app-shell"
      className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
    >
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        dashboard={dashboard}
        apiOnline={apiOnline}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="lg:pl-64 flex min-h-screen flex-col">
        <Header
          activeSection={activeSection}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onRefresh={loadAll}
          refreshing={refreshing}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
        />

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            {oauthNotice && (
              <div
                className={`mb-6 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                  oauthNotice.type === 'success'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300'
                    : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                <span>{oauthNotice.message}</span>
                <button
                  type="button"
                  onClick={() => setOauthNotice(null)}
                  className="font-medium underline opacity-80 hover:opacity-100"
                >
                  Cerrar
                </button>
              </div>
            )}

            {!apiOnline && !refreshing && (
              <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                No se pudo conectar con el backend Express en{' '}
                <code className="font-mono font-semibold">http://localhost:3001</code>. Ejecuta{' '}
                <code className="font-mono font-semibold">npm run dev</code> para iniciar el servidor API y el frontend juntos.
              </div>
            )}

            {activeSection === 'dashboard' && (
              <DashboardView
                dashboard={dashboard}
                theme={theme}
                onNavigate={setActiveSection}
              />
            )}

            {activeSection === 'projects' && (
              <ProjectsView
                projects={projects}
                theme={theme}
                gscConnected={Boolean(gscStatus?.connected)}
                onDataChanged={loadAll}
              />
            )}

            {activeSection === 'apis' && (
              <ApiGscView
                providers={providers}
                gscStatus={gscStatus}
                onDataChanged={loadAll}
              />
            )}

            {activeSection === 'backup' && (
              <ExportBackupView health={health} onDataChanged={loadAll} />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}

export default App;
