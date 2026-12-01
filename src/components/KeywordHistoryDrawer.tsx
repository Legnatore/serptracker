import {
  Award,
  ExternalLink,
  History,
  Loader2,
  Monitor,
  Smartphone,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import type { Keyword, Ranking } from '../types';

interface KeywordHistoryDrawerProps {
  keyword: Keyword | null;
  projectDomain: string;
  theme: 'light' | 'dark';
  onClose: () => void;
}

interface ChartPoint {
  id: number;
  label: string;
  fullDate: string;
  position: number | null;
  rawPosition: number;
  source: 'serp' | 'gsc';
  url_found: string | null;
  clicks: number;
  impressions: number;
  has_ai_overview: boolean;
  has_featured_snippet: boolean;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short' });
}

function formatFullDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function CustomSourceDot(props: {
  cx?: number;
  cy?: number;
  payload?: ChartPoint;
}) {
  const { cx, cy, payload } = props;
  if (cx === undefined || cy === undefined || !payload || payload.position === null) {
    return null;
  }
  const fill = payload.source === 'gsc' ? '#0284c7' : '#059669';
  return (
    <circle
      cx={cx}
      cy={cy}
      r={5}
      fill={fill}
      stroke="#ffffff"
      strokeWidth={2}
    />
  );
}

function CustomHistoryTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ChartPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;
  return (
    <div className="max-w-xs rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-3">
        <span className="font-medium text-slate-600 dark:text-slate-300">{point.fullDate}</span>
        <span
          className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
            point.source === 'gsc'
              ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300'
              : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
          }`}
        >
          {point.source}
        </span>
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="font-mono text-lg font-bold text-slate-900 dark:text-slate-100">
          {point.rawPosition > 0 ? `#${point.rawPosition}` : '>100'}
        </span>
        {point.source === 'gsc' && (
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            {point.clicks} clics · {point.impressions} imp.
          </span>
        )}
      </div>
      {point.url_found && (
        <p className="mt-1 font-mono text-[11px] text-slate-500 truncate dark:text-slate-400">
          {point.url_found}
        </p>
      )}
      {(point.has_ai_overview || point.has_featured_snippet) && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {point.has_ai_overview && (
            <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:bg-amber-500/20 dark:text-amber-300">
              AI Overview
            </span>
          )}
          {point.has_featured_snippet && (
            <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-500/20 dark:text-sky-300">
              Featured Snippet
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function KeywordHistoryDrawer({
  keyword,
  projectDomain,
  theme,
  onClose,
}: KeywordHistoryDrawerProps) {
  const [rankings, setRankings] = useState<Ranking[]>([]);
  const [loadedKeywordId, setLoadedKeywordId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const keywordId = keyword?.id ?? null;

  useEffect(() => {
    if (keywordId === null) return;
    let cancelled = false;
    api
      .getKeywordRankings(keywordId)
      .then((rows) => {
        if (!cancelled) {
          setRankings(rows);
          setLoadedKeywordId(keywordId);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error cargando historial');
          setLoadedKeywordId(keywordId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [keywordId]);

  if (!keyword) return null;

  const loading = loadedKeywordId !== keyword.id;
  const isDark = theme === 'dark';
  const gridStroke = isDark ? '#1e293b' : '#e2e8f0';
  const axisTick = isDark ? '#94a3b8' : '#64748b';

  // Chronological order (oldest -> newest) for the chart
  const chartData: ChartPoint[] = [...rankings]
    .reverse()
    .map((r) => ({
      id: r.id,
      label: formatShortDate(r.checked_at),
      fullDate: formatFullDate(r.checked_at),
      position: r.position > 0 ? r.position : null,
      rawPosition: r.position,
      source: r.source,
      url_found: r.url_found,
      clicks: r.clicks,
      impressions: r.impressions,
      has_ai_overview: r.has_ai_overview,
      has_featured_snippet: r.has_featured_snippet,
    }));

  const rankedPositions = chartData
    .map((d) => d.position)
    .filter((p): p is number => p !== null);
  const maxRank = rankedPositions.length > 0 ? Math.max(...rankedPositions, 10) : 20;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Drawer Panel */}
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Evolución histórica de ${keyword.term}`}
        className="relative z-10 flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-slate-900"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200/80 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <History className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Evolución Histórica</span>
              <span>·</span>
              <span className="font-mono">{projectDomain}</span>
            </div>
            <h2 className="mt-1 text-base font-semibold text-slate-900 truncate dark:text-slate-100">
              {keyword.term}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-2 py-0.5 text-[11px] capitalize text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {keyword.device === 'mobile' ? (
                  <Smartphone className="h-3 w-3 text-sky-500" />
                ) : (
                  <Monitor className="h-3 w-3 text-slate-400" />
                )}
                {keyword.device}
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                Actual:{' '}
                <strong className="text-slate-900 dark:text-slate-100">
                  {keyword.latest_position === null || keyword.latest_position === undefined
                    ? '—'
                    : keyword.latest_position === 0
                      ? '>100'
                      : `#${keyword.latest_position}`}
                </strong>
              </span>
              {keyword.best_position && (
                <span className="inline-flex items-center gap-1 font-mono text-xs text-emerald-700 dark:text-emerald-400">
                  <Trophy className="h-3 w-3" />
                  Mejor: #{keyword.best_position}
                </span>
              )}
            </div>
          </div>
          <button
            id="btn-close-history-drawer"
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            aria-label="Cerrar panel histórico"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}

          {/* Chart Card */}
          <div className="rounded-xl border border-slate-200/90 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-slate-950/50">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Posición en Google (eje Y invertido: #1 arriba)
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {rankings.length} {rankings.length === 1 ? 'registro guardado' : 'registros guardados'}
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" />
                  SERP API
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-sky-600" />
                  Google Search Console
                </span>
              </div>
            </div>

            {loading ? (
              <div className="flex h-64 items-center justify-center text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Cargando historial desde SQLite...
              </div>
            ) : chartData.length === 0 || rankedPositions.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  Sin puntos posicionados en Top 100 todavía
                </p>
                <p className="mt-1 max-w-sm">
                  Ejecuta una comprobación SERP o sincroniza Google Search Console para trazar la curva de evolución.
                </p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 12, right: 16, left: -14, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: axisTick }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      reversed
                      allowDecimals={false}
                      domain={[1, Math.min(100, Math.ceil(maxRank * 1.15))]}
                      tick={{ fontSize: 11, fill: axisTick }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `#${v}`}
                    />
                    <Tooltip content={<CustomHistoryTooltip />} />
                    <Line
                      type="monotone"
                      dataKey="position"
                      stroke={isDark ? '#94a3b8' : '#475569'}
                      strokeWidth={2}
                      connectNulls
                      dot={<CustomSourceDot />}
                      activeDot={{ r: 7, strokeWidth: 2 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* Historical Log Table */}
          <div>
            <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Registro cronológico
            </h3>
            {loading ? null : rankings.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aún no existen chequeos registrados para esta keyword.
              </p>
            ) : (
              <div className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-3.5 py-2.5 font-semibold">Fecha</th>
                      <th className="px-3 py-2.5 font-semibold">Posición</th>
                      <th className="px-3 py-2.5 font-semibold">Origen</th>
                      <th className="px-3 py-2.5 font-semibold">URL / Features</th>
                      <th className="px-3 py-2.5 font-semibold text-right">Clics / Imp.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {rankings.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-3.5 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {formatFullDate(row.checked_at)}
                        </td>
                        <td className="px-3 py-2.5 font-mono font-semibold tabular-nums">
                          <span
                            className={`inline-flex min-w-[2.4rem] justify-center rounded px-1.5 py-0.5 ${
                              row.position === 0
                                ? 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                : row.position <= 3
                                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                                  : row.position <= 10
                                    ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {row.position > 0 ? `#${row.position}` : '>100'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                              row.source === 'gsc'
                                ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                            }`}
                          >
                            {row.source}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 max-w-[14rem]">
                          {row.url_found ? (
                            <a
                              href={row.url_found}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 hover:text-emerald-600 dark:text-slate-300 dark:hover:text-emerald-400"
                            >
                              <span className="truncate max-w-[12rem]">{row.url_found}</span>
                              <ExternalLink className="h-3 w-3 shrink-0" />
                            </a>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                          {(row.has_ai_overview || row.has_featured_snippet) && (
                            <div className="mt-1 flex items-center gap-1.5">
                              {row.has_ai_overview && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] text-amber-600 dark:text-amber-400"
                                  title="AI Overview presente"
                                >
                                  <Sparkles className="h-3 w-3" />
                                  AI
                                </span>
                              )}
                              {row.has_featured_snippet && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[10px] text-sky-600 dark:text-sky-400"
                                  title="Featured Snippet presente"
                                >
                                  <Award className="h-3 w-3" />
                                  Snippet
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {row.clicks} / {row.impressions}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
