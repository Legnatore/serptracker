import {
  ArrowUpRight,
  Award,
  FolderKanban,
  Gauge,
  KeyRound,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { StatCard } from '../components/StatCard';
import type { DashboardData, NavSection } from '../types';

interface DashboardViewProps {
  dashboard: DashboardData | null;
  theme: 'light' | 'dark';
  onNavigate: (section: NavSection) => void;
}

const BUCKET_COLORS = ['#059669', '#10b981', '#0ea5e9', '#f59e0b', '#94a3b8'];

export function DashboardView({ dashboard, theme, onNavigate }: DashboardViewProps) {
  const kpis = dashboard?.kpis;
  const trend = dashboard?.trend ?? [];
  const distribution = dashboard?.distribution ?? [
    { bucket: 'Top 1-3', count: 0 },
    { bucket: 'Top 4-10', count: 0 },
    { bucket: 'Top 11-30', count: 0 },
    { bucket: 'Top 31-100', count: 0 },
    { bucket: '> 100', count: 0 },
  ];
  const recentRankings = dashboard?.recent_rankings ?? [];

  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTick = isDark ? '#94a3b8' : '#64748b';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: '0.5rem',
    fontSize: '12px',
    color: isDark ? '#f1f5f9' : '#0f172a',
  };

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Proyectos activos"
          value={kpis?.projects ?? 0}
          helper={kpis?.gsc_connected ? 'Google Search Console conectado' : 'GSC listo para configurar'}
          icon={FolderKanban}
          tone="slate"
        />
        <StatCard
          label="Keywords monitorizadas"
          value={kpis?.keywords ?? 0}
          helper={`${kpis?.top3 ?? 0} en Top 3 · ${kpis?.top10 ?? 0} en Top 10`}
          icon={Search}
          tone="sky"
        />
        <StatCard
          label="Posición media global"
          value={kpis && kpis.avg_position > 0 ? `#${kpis.avg_position}` : '—'}
          helper={`${kpis?.ai_overview_count ?? 0} AI Overview · ${kpis?.featured_snippet_count ?? 0} Featured`}
          icon={Target}
          tone="emerald"
        />
        <StatCard
          label="Cuota SERP disponible"
          value={(kpis?.quota_remaining ?? 0).toLocaleString('es-ES')}
          helper={`${kpis?.active_providers ?? 0} proveedores activos (${kpis?.quota_used ?? 0}/${kpis?.quota_total ?? 0})`}
          icon={Gauge}
          tone="amber"
        />
      </section>

      {/* Charts Row */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        {/* Average Position Evolution */}
        <div className="xl:col-span-2 rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Evolución de Posición Media
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Histórico consolidado SERP + GSC (eje invertido: posición #1 en la parte superior)
              </p>
            </div>
            <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              Últimos 30 días
            </span>
          </div>

          {trend.length > 0 ? (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="posGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fontSize: 11, fill: axisTick }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    reversed
                    domain={[1, 'auto']}
                    tick={{ fontSize: 11, fill: axisTick }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Area
                    type="monotone"
                    dataKey="avg_position"
                    name="Posición media"
                    stroke="#10b981"
                    strokeWidth={2.2}
                    fill="url(#posGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-6 text-center dark:border-slate-800 dark:bg-slate-950/40">
              <Target className="h-8 w-8 text-slate-400 dark:text-slate-500" />
              <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
                Aún no hay lecturas de rankings registradas
              </p>
              <p className="mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Crea tu primer proyecto, añade keywords y conecta tus APIs SERP gratuitas o Google Search Console para visualizar el histórico diario.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button
                  id="btn-empty-go-projects"
                  type="button"
                  onClick={() => onNavigate('projects')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-emerald-700"
                >
                  Crear proyecto
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
                <button
                  id="btn-empty-go-apis"
                  type="button"
                  onClick={() => onNavigate('apis')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Configurar APIs
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Distribution BarChart */}
        <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Distribución SERP
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Keywords según tramo actual en Google
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={distribution} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis
                  dataKey="bucket"
                  tick={{ fontSize: 11, fill: axisTick }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11, fill: axisTick }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="count" name="Keywords" radius={[6, 6, 0, 0]} maxBarSize={38}>
                  {distribution.map((entry, idx) => (
                    <Cell key={entry.bucket} fill={BUCKET_COLORS[idx % BUCKET_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Latest Rankings Table */}
      <section className="rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Últimos chequeos registrados
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Posiciones más recientes detectadas vía rotación SERP o Google Search Console
            </p>
          </div>
          <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-amber-500" />
              AI Overview: <strong className="font-mono text-slate-700 dark:text-slate-200">{kpis?.ai_overview_count ?? 0}</strong>
            </span>
            <span className="inline-flex items-center gap-1">
              <Award className="h-3.5 w-3.5 text-sky-500" />
              Snippet: <strong className="font-mono text-slate-700 dark:text-slate-200">{kpis?.featured_snippet_count ?? 0}</strong>
            </span>
          </div>
        </div>

        {recentRankings.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            Sin registros en la tabla <code className="font-mono text-slate-700 dark:text-slate-300">rankings</code> todavía. Los resultados aparecerán aquí en cuanto ejecutes tu primer rastreo.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">Keyword</th>
                  <th className="px-4 py-3 font-semibold">Proyecto</th>
                  <th className="px-4 py-3 font-semibold">Posición</th>
                  <th className="px-4 py-3 font-semibold">SERP Features</th>
                  <th className="px-4 py-3 font-semibold">Fuente</th>
                  <th className="px-4 py-3 font-semibold text-right">Clics / Imp.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {recentRankings.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-slate-100">
                      <div>{row.term}</div>
                      <div className="text-[11px] font-normal text-slate-500 truncate max-w-xs dark:text-slate-400">
                        {row.url_found || 'Sin URL rankeada'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                      <div>{row.project_name}</div>
                      <div className="font-mono text-[11px] text-slate-400">{row.project_domain}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex min-w-[2.5rem] justify-center rounded-md px-2 py-0.5 font-mono font-semibold tabular-nums ${
                          row.position === 0
                            ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                            : row.position <= 3
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                              : row.position <= 10
                                ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-400'
                                : 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400'
                        }`}
                      >
                        {row.position === 0 ? '>100' : `#${row.position}`}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {row.has_ai_overview && (
                          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                            AI Overview
                          </span>
                        )}
                        {row.has_featured_snippet && (
                          <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                            Snippet
                          </span>
                        )}
                        {!row.has_ai_overview && !row.has_featured_snippet && (
                          <span className="text-slate-400">—</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {row.source}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                      {row.clicks.toLocaleString('es-ES')} / {row.impressions.toLocaleString('es-ES')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
