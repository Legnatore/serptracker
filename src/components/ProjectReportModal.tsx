import {
  Award,
  Calendar,
  FileText,
  Globe,
  Loader2,
  MapPin,
  Printer,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import type { Project, ProjectReport } from '../types';

interface ProjectReportModalProps {
  project: Project | null;
  onClose: () => void;
}

function formatReportDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  return d.toLocaleDateString('es-ES', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });
}

function compactUrl(url: string | null | undefined, domain: string): string {
  if (!url) return '—';
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || '/';
  } catch {
    return url.replace(new RegExp(`^https?://(www\\.)?${domain}`, 'i'), '') || url;
  }
}

export function ProjectReportModal({ project, onClose }: ProjectReportModalProps) {
  const [report, setReport] = useState<ProjectReport | null>(null);
  const [loadedProjectId, setLoadedProjectId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Customizable Agency Header Fields
  const [reportTitle, setReportTitle] = useState('Informe de Posicionamiento SEO');
  const [agencyName, setAgencyName] = useState('SERPTracker Pro · Agencia SEO');
  const [reportDateCustom, setReportDateCustom] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [executiveNote, setExecutiveNote] = useState('');

  const projectId = project?.id ?? null;

  useEffect(() => {
    if (projectId === null) return;
    document.body.classList.add('printing-report');
    let cancelled = false;

    api
      .getProjectReport(projectId)
      .then((data) => {
        if (!cancelled) {
          setReport(data);
          setLoadedProjectId(projectId);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error generando el informe');
          setLoadedProjectId(projectId);
        }
      });

    return () => {
      cancelled = true;
      document.body.classList.remove('printing-report');
    };
  }, [projectId]);

  if (!project) return null;

  const loading = loadedProjectId !== project.id;

  const content = (
    <div className="print-report-overlay fixed inset-0 z-50 overflow-y-auto bg-slate-950/70 p-4 sm:p-6 backdrop-blur-xs">
      {/* Top Customization & Print Bar (hidden on print) */}
      <div className="no-print mx-auto mb-4 max-w-5xl rounded-xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <FileText className="h-4.5 w-4.5 text-emerald-600 dark:text-emerald-400" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Vista previa de Informe Imprimible / PDF
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Personaliza la cabecera y pulsa «Guardar como PDF» para exportar un documento A4 limpio.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              id="btn-print-report-pdf"
              type="button"
              disabled={loading}
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              Guardar como PDF
            </button>
            <button
              id="btn-close-report-modal"
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              aria-label="Cerrar vista previa de informe"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Editable Agency Header Controls */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Título del informe
            </label>
            <input
              type="text"
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Nombre de agencia / consultor
            </label>
            <input
              type="text"
              value={agencyName}
              onChange={(e) => setAgencyName(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Fecha del informe
            </label>
            <input
              type="date"
              value={reportDateCustom}
              onChange={(e) => setReportDateCustom(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="sm:col-span-3">
            <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-400">
              Resumen ejecutivo / Comentarios para el cliente (opcional)
            </label>
            <input
              type="text"
              value={executiveNote}
              onChange={(e) => setExecutiveNote(e.target.value)}
              placeholder="Ej. Evolución positiva tras la optimización técnica y de contenidos del último mes."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
        </div>
      </div>

      {/* Printable Agency Sheet (Always crisp white light-paper styling) */}
      <article className="print-report-sheet mx-auto max-w-5xl rounded-xl border border-slate-200 bg-white p-8 text-slate-900 shadow-2xl">
        {loading ? (
          <div className="flex h-64 items-center justify-center text-sm text-slate-500">
            <Loader2 className="mr-2 h-5 w-5 animate-spin text-emerald-600" />
            Generando informe de posicionamiento...
          </div>
        ) : error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700">
            {error}
          </div>
        ) : report ? (
          <div className="space-y-7">
            {/* Agency Header */}
            <div className="print-avoid-break flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-5">
              <div>
                <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  <TrendingUp className="h-4 w-4" />
                  <span>{agencyName}</span>
                </div>
                <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900">
                  {reportTitle}
                </h1>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
                  <span className="font-semibold text-slate-900">{report.project.name}</span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1 font-mono text-emerald-700">
                    <Globe className="h-3.5 w-3.5" />
                    {report.project.domain}
                  </span>
                  <span>·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-slate-400" />
                    {report.project.location_name} ({report.project.country_code.toUpperCase()})
                  </span>
                </div>
              </div>

              <div className="text-right">
                <div className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-medium text-slate-700">
                  <Calendar className="h-3.5 w-3.5 text-slate-500" />
                  {formatReportDate(`${reportDateCustom}T12:00:00Z`)}
                </div>
                <div className="mt-1.5 text-[11px] text-slate-500">
                  {report.kpis.total_keywords} keywords monitorizadas
                </div>
              </div>
            </div>

            {/* Optional Executive Note */}
            {executiveNote.trim() && (
              <div className="print-avoid-break rounded-lg border-l-4 border-emerald-600 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-700">
                {executiveNote}
              </div>
            )}

            {/* KPI Summary Grid */}
            <section className="print-avoid-break grid grid-cols-3 gap-3 sm:grid-cols-6">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Visibilidad
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {report.kpis.visibility_score}%
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Pos. Media
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {report.kpis.avg_position > 0 ? `#${report.kpis.avg_position}` : '—'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-emerald-50/60 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                  Top 3
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {report.kpis.top3}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-sky-50/60 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-700">
                  Top 10
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-sky-700 tabular-nums">
                  {report.kpis.top10}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Top 100
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                  {report.kpis.top100}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Subidas / Baj.
                </div>
                <div className="mt-1 font-mono text-base font-bold tabular-nums">
                  <span className="text-emerald-600">+{report.kpis.gained}</span>
                  <span className="mx-1 text-slate-300">/</span>
                  <span className="text-rose-600">-{report.kpis.dropped}</span>
                </div>
              </div>
            </section>

            {/* Visibility Evolution Chart */}
            <section className="print-avoid-break rounded-xl border border-slate-200 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Evolución de Visibilidad Orgánica
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Índice ponderado de visibilidad (0–100%) en Google durante los últimos registros
                  </p>
                </div>
                <div className="flex items-center gap-3 text-[11px] text-slate-500">
                  <span>
                    AI Overview:{' '}
                    <strong className="font-mono text-slate-800">
                      {report.kpis.ai_overview_count}
                    </strong>
                  </span>
                  <span>
                    Featured Snippets:{' '}
                    <strong className="font-mono text-slate-800">
                      {report.kpis.featured_snippet_count}
                    </strong>
                  </span>
                </div>
              </div>

              {report.trend.length > 0 ? (
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={report.trend}
                      margin={{ top: 8, right: 16, left: -12, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="reportVisGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#059669" stopOpacity={0.25} />
                          <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="date"
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tick={{ fontSize: 10, fill: '#64748b' }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <Tooltip
                        formatter={(value) => [`${String(value ?? 0)}%`, 'Visibilidad']}
                        contentStyle={{
                          borderRadius: '0.5rem',
                          borderColor: '#e2e8f0',
                          fontSize: '11px',
                        }}
                      />
                      <Area
                        type="monotone"
                        dataKey="visibility_score"
                        name="Visibilidad (%)"
                        stroke="#059669"
                        strokeWidth={2.2}
                        fill="url(#reportVisGrad)"
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="flex h-32 items-center justify-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
                  Aún no hay suficientes registros históricos para trazar la curva de visibilidad.
                </div>
              )}
            </section>

            {/* Clean Positions Table */}
            <section>
              <h2 className="mb-3 text-sm font-semibold text-slate-900">
                Detalle de Posiciones ({report.keywords.length} keywords)
              </h2>
              <table className="w-full text-left text-[11px] border border-slate-200">
                <thead className="bg-slate-100 text-[10px] uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold border-b border-slate-200">Keyword</th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200">Disp.</th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200 text-center">
                      Actual
                    </th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200 text-center">
                      Var.
                    </th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200 text-center">
                      Mejor
                    </th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200">
                      URL Posicionada
                    </th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200 text-center">
                      SERP
                    </th>
                    <th className="px-2.5 py-2.5 font-semibold border-b border-slate-200 text-center">
                      Fuente
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {report.keywords.map((kw) => {
                    const pos = kw.latest_position;
                    const delta = kw.position_change;
                    return (
                      <tr key={kw.id} className="bg-white">
                        <td className="px-3 py-2 font-medium text-slate-900">{kw.term}</td>
                        <td className="px-2.5 py-2 capitalize text-slate-600">{kw.device}</td>
                        <td className="px-2.5 py-2 text-center font-mono font-bold tabular-nums">
                          <span
                            className={`inline-block min-w-[2.2rem] rounded px-1.5 py-0.5 ${
                              pos === null || pos === undefined || pos === 0
                                ? 'bg-slate-100 text-slate-500'
                                : pos <= 3
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : pos <= 10
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {pos === null || pos === undefined
                              ? '—'
                              : pos === 0
                                ? '>100'
                                : `#${pos}`}
                          </span>
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono tabular-nums">
                          {delta === null || delta === undefined ? (
                            <span className="text-slate-400">—</span>
                          ) : delta > 0 ? (
                            <span className="font-semibold text-emerald-700">+{delta}</span>
                          ) : delta < 0 ? (
                            <span className="font-semibold text-rose-700">{delta}</span>
                          ) : (
                            <span className="text-slate-400">0</span>
                          )}
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono text-slate-600 tabular-nums">
                          {kw.best_position ? `#${kw.best_position}` : '—'}
                        </td>
                        <td className="px-2.5 py-2 font-mono text-[10px] text-slate-600 max-w-[13rem] truncate">
                          {compactUrl(kw.latest_url_found, report.project.domain)}
                        </td>
                        <td className="px-2.5 py-2 text-center">
                          <div className="inline-flex items-center gap-1">
                            {kw.latest_has_ai_overview && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1 py-0.5 text-[9px] font-semibold text-amber-800">
                                <Sparkles className="h-2.5 w-2.5" />
                                AI
                              </span>
                            )}
                            {kw.latest_has_featured_snippet && (
                              <span className="inline-flex items-center gap-0.5 rounded bg-sky-100 px-1 py-0.5 text-[9px] font-semibold text-sky-800">
                                <Award className="h-2.5 w-2.5" />
                                FS
                              </span>
                            )}
                            {!kw.latest_has_ai_overview && !kw.latest_has_featured_snippet && (
                              <span className="text-slate-400">—</span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2 text-center font-mono text-[10px] uppercase text-slate-600">
                          {kw.latest_source || '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            {/* Report Footer */}
            <footer className="print-avoid-break flex items-center justify-between border-t border-slate-200 pt-3 text-[10px] text-slate-400">
              <span>Generado por {agencyName}</span>
              <span className="font-mono">{report.project.domain}</span>
            </footer>
          </div>
        ) : null}
      </article>
    </div>
  );

  return createPortal(content, document.body);
}
