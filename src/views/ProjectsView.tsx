import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  FlaskConical,
  Globe,
  LineChart as LineChartIcon,
  ListPlus,
  Loader2,
  MapPin,
  Monitor,
  Play,
  Plus,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Square,
  Tag,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { KeywordHistoryDrawer } from '../components/KeywordHistoryDrawer';
import { ProjectReportModal } from '../components/ProjectReportModal';
import { api } from '../lib/api';
import type {
  CheckFrequency,
  DeviceType,
  GscSite,
  Keyword,
  PriorityLevel,
  Project,
} from '../types';

interface ProjectsViewProps {
  projects: Project[];
  theme: 'light' | 'dark';
  gscConnected: boolean;
  onDataChanged: () => Promise<void>;
}

interface CheckProgressState {
  running: boolean;
  mode: string;
  current: number;
  total: number;
  percent: number;
  lastMessage: string;
  failoverNote: string | null;
}

type RankBucketFilter = 'all' | 'top3' | 'top10' | 'top100' | 'unranked';

function formatCompactUrl(url: string, domain: string): string {
  try {
    const parsed = new URL(url);
    const path = `${parsed.pathname}${parsed.search}`;
    return path === '/' ? '/' : path;
  } catch {
    return url.replace(new RegExp(`^https?://(www\\.)?${domain}`, 'i'), '') || url;
  }
}

export function ProjectsView({
  projects,
  theme,
  gscConnected,
  onDataChanged,
}: ProjectsViewProps) {
  const [selectedProjectId, setSelectedProjectId] = useState<number | null>(null);
  const [keywords, setKeywords] = useState<Keyword[]>([]);
  const [loadedProjectId, setLoadedProjectId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Modals & Drawer
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [historyKeyword, setHistoryKeyword] = useState<Keyword | null>(null);

  // GSC verified sites for project creation selector
  const [gscSites, setGscSites] = useState<GscSite[]>([]);
  const [loadingSites, setLoadingSites] = useState(false);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | PriorityLevel>('all');
  const [rankFilter, setRankFilter] = useState<RankBucketFilter>('all');

  // SERP check SSE state
  const [simulatorMode, setSimulatorMode] = useState(true);
  const [checkingKeywordId, setCheckingKeywordId] = useState<number | null>(null);
  const [progress, setProgress] = useState<CheckProgressState | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // GSC sync state
  const [syncingGsc, setSyncingGsc] = useState(false);
  const [discoverNewGsc, setDiscoverNewGsc] = useState(false);
  const [gscSyncMessage, setGscSyncMessage] = useState<string | null>(null);

  // New project form state
  const [projName, setProjName] = useState('');
  const [projDomain, setProjDomain] = useState('');
  const [projCountry, setProjCountry] = useState('es');
  const [projLanguage, setProjLanguage] = useState('es');
  const [projLocation, setProjLocation] = useState('Madrid, Spain');
  const [projGscUrl, setProjGscUrl] = useState('');
  const [savingProject, setSavingProject] = useState(false);

  // Bulk keywords modal state
  const [bulkTermsText, setBulkTermsText] = useState('');
  const [bulkDevice, setBulkDevice] = useState<DeviceType>('desktop');
  const [bulkPriority, setBulkPriority] = useState<PriorityLevel>('medium');
  const [bulkFrequency, setBulkFrequency] = useState<CheckFrequency>('weekly');
  const [bulkTags, setBulkTags] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);

  const selectedProject =
    projects.find((p) => p.id === selectedProjectId) ?? projects[0] ?? null;
  const activeProjectId = selectedProject?.id ?? null;

  useEffect(() => {
    if (activeProjectId === null) return;
    let cancelled = false;
    api
      .getProjectKeywords(activeProjectId)
      .then((rows) => {
        if (!cancelled) {
          setKeywords(rows);
          setLoadedProjectId(activeProjectId);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Error cargando keywords');
          setLoadedProjectId(activeProjectId);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [activeProjectId]);

  const displayedKeywords = useMemo(
    () => (activeProjectId === null ? [] : keywords),
    [activeProjectId, keywords],
  );
  const loadingKeywords = activeProjectId !== null && loadedProjectId !== activeProjectId;

  // Compute Pro Rank Tracker KPIs for the selected project
  const kpis = useMemo(() => {
    const ranked = displayedKeywords.filter(
      (k) => k.latest_position !== null && k.latest_position !== undefined && k.latest_position > 0,
    );
    const avgPosition =
      ranked.length > 0
        ? Number(
            (
              ranked.reduce((sum, k) => sum + (k.latest_position ?? 0), 0) / ranked.length
            ).toFixed(1),
          )
        : 0;
    const top3 = ranked.filter((k) => (k.latest_position ?? 999) <= 3).length;
    const top10 = ranked.filter((k) => (k.latest_position ?? 999) <= 10).length;
    const top100 = ranked.filter((k) => (k.latest_position ?? 999) <= 100).length;
    const gained = displayedKeywords.filter(
      (k) => k.position_change !== null && k.position_change !== undefined && k.position_change > 0,
    ).length;
    const dropped = displayedKeywords.filter(
      (k) => k.position_change !== null && k.position_change !== undefined && k.position_change < 0,
    ).length;
    const dueCount = displayedKeywords.filter((k) => k.is_due).length;

    return { avgPosition, top3, top10, top100, gained, dropped, dueCount };
  }, [displayedKeywords]);

  // Filtered table rows
  const filteredKeywords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return displayedKeywords.filter((kw) => {
      if (q) {
        const hay = `${kw.term} ${kw.latest_url_found ?? ''} ${kw.target_url ?? ''} ${kw.tags}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (priorityFilter !== 'all' && kw.priority !== priorityFilter) {
        return false;
      }
      const pos = kw.latest_position;
      if (rankFilter === 'top3') return pos !== null && pos !== undefined && pos >= 1 && pos <= 3;
      if (rankFilter === 'top10') return pos !== null && pos !== undefined && pos >= 1 && pos <= 10;
      if (rankFilter === 'top100')
        return pos !== null && pos !== undefined && pos >= 1 && pos <= 100;
      if (rankFilter === 'unranked') return pos === null || pos === undefined || pos === 0;
      return true;
    });
  }, [displayedKeywords, searchQuery, priorityFilter, rankFilter]);

  const parsedBulkLines = useMemo(
    () =>
      bulkTermsText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [bulkTermsText],
  );

  async function openNewProjectModal() {
    setShowProjectModal(true);
    if (gscConnected && gscSites.length === 0) {
      setLoadingSites(true);
      try {
        const { sites } = await api.getGscSites();
        setGscSites(sites);
      } catch {
        // fallback to manual input if sites call fails
      } finally {
        setLoadingSites(false);
      }
    }
  }

  async function handleCreateProject(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavingProject(true);
    try {
      const created = await api.createProject({
        name: projName,
        domain: projDomain,
        country_code: projCountry,
        language: projLanguage,
        location_name: projLocation,
        gsc_site_url: projGscUrl || null,
      });
      setProjName('');
      setProjDomain('');
      setProjGscUrl('');
      setShowProjectModal(false);
      await onDataChanged();
      setSelectedProjectId(created.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al crear el proyecto');
    } finally {
      setSavingProject(false);
    }
  }

  async function handleDeleteProject(id: number) {
    setError(null);
    try {
      await api.deleteProject(id);
      if (selectedProjectId === id) {
        setSelectedProjectId(null);
      }
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al eliminar el proyecto');
    }
  }

  async function handleBulkAddKeywords(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProject || parsedBulkLines.length === 0) return;
    setError(null);
    setSavingBulk(true);
    try {
      const res = await api.createKeywordsBulk(selectedProject.id, {
        terms: parsedBulkLines,
        device: bulkDevice,
        priority: bulkPriority,
        check_frequency: bulkFrequency,
        tags: bulkTags,
      });
      setBulkTermsText('');
      setBulkTags('');
      setShowBulkModal(false);
      const updated = await api.getProjectKeywords(selectedProject.id);
      setKeywords(updated);
      setGscSyncMessage(
        `${res.inserted_count} keyword${res.inserted_count === 1 ? '' : 's'} añadida${res.inserted_count === 1 ? '' : 's'}${
          res.skipped_duplicates > 0 ? ` (${res.skipped_duplicates} duplicadas omitidas)` : ''
        }.`,
      );
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al añadir keywords en bloque');
    } finally {
      setSavingBulk(false);
    }
  }

  async function handleInlineUpdateKeyword(
    kw: Keyword,
    patch: Partial<{ priority: PriorityLevel; check_frequency: CheckFrequency }>,
  ) {
    setError(null);
    // Optimistic update
    setKeywords((prev) =>
      prev.map((item) => (item.id === kw.id ? { ...item, ...patch } : item)),
    );
    try {
      const updated = await api.updateKeyword(kw.id, patch);
      setKeywords((prev) =>
        prev.map((item) =>
          item.id === kw.id
            ? {
                ...item,
                priority: updated.priority,
                check_frequency: updated.check_frequency,
                is_due: updated.is_due,
              }
            : item,
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo actualizar la keyword');
      if (selectedProject) {
        const refreshed = await api.getProjectKeywords(selectedProject.id);
        setKeywords(refreshed);
      }
    }
  }

  async function handleDeleteKeyword(keywordId: number) {
    if (!selectedProject) return;
    setError(null);
    try {
      await api.deleteKeyword(keywordId);
      setKeywords((prev) => prev.filter((k) => k.id !== keywordId));
      if (historyKeyword?.id === keywordId) {
        setHistoryKeyword(null);
      }
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al eliminar keyword');
    }
  }

  function handleCancelCheck() {
    abortRef.current?.abort();
  }

  async function runSseCheck(path: string, modeLabel: string, singleKeywordId: number | null = null) {
    if (!selectedProject) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setError(null);
    setCheckingKeywordId(singleKeywordId);
    setProgress({
      running: true,
      mode: modeLabel,
      current: 0,
      total: singleKeywordId ? 1 : displayedKeywords.length,
      percent: 0,
      lastMessage: 'Iniciando motor SERP...',
      failoverNote: null,
    });

    try {
      await api.streamRankCheck(path, {
        simulate: simulatorMode,
        signal: controller.signal,
        onEvent: (eventName, data) => {
          if (eventName === 'start') {
            const total = Number(data.total ?? 0);
            setProgress((prev) => ({
              running: true,
              mode: modeLabel,
              current: 0,
              total,
              percent: total === 0 ? 100 : 0,
              lastMessage:
                total === 0
                  ? 'Todas las keywords están al día según su frecuencia.'
                  : `Rastreando ${total} keyword${total === 1 ? '' : 's'}${data.simulator ? ' (Simulador Local)' : ''}...`,
              failoverNote: prev?.failoverNote ?? null,
            }));
          } else if (eventName === 'progress') {
            setProgress((prev) => ({
              running: true,
              mode: modeLabel,
              current: Number(data.current ?? prev?.current ?? 0),
              total: Number(data.total ?? prev?.total ?? 1),
              percent: Number(data.percent ?? prev?.percent ?? 0),
              lastMessage: `Comprobando "${String(data.term ?? '')}" (${String(data.device ?? 'desktop')})...`,
              failoverNote: prev?.failoverNote ?? null,
            }));
          } else if (eventName === 'failover') {
            setProgress((prev) =>
              prev
                ? {
                    ...prev,
                    failoverNote: `Failover automático: ${String(data.label ?? data.provider_name)} (HTTP ${String(data.status_code ?? 'err')}) → saltando a la siguiente API...`,
                  }
                : prev,
            );
          } else if (eventName === 'result') {
            const ranking = data.ranking as { position?: number } | undefined;
            const posLabel =
              ranking && ranking.position && ranking.position > 0 ? `#${ranking.position}` : '>100';
            setProgress((prev) => ({
              running: true,
              mode: modeLabel,
              current: Number(data.current ?? prev?.current ?? 1),
              total: Number(data.total ?? prev?.total ?? 1),
              percent: Number(data.percent ?? 100),
              lastMessage: `"${String(data.term ?? '')}" → ${posLabel}`,
              failoverNote: prev?.failoverNote ?? null,
            }));
          } else if (eventName === 'error') {
            setError(String(data.message ?? 'Error comprobando keyword'));
          } else if (eventName === 'complete') {
            const completed = Number(data.completed ?? 0);
            const failed = Number(data.failed ?? 0);
            const skipped = Number(data.skipped ?? 0);
            setProgress((prev) => ({
              running: false,
              mode: modeLabel,
              current: Number(data.total ?? prev?.total ?? 0),
              total: Number(data.total ?? prev?.total ?? 0),
              percent: 100,
              lastMessage: `Completado: ${completed} OK${failed ? ` · ${failed} error(es)` : ''}${skipped ? ` · ${skipped} omitidas` : ''}`,
              failoverNote: prev?.failoverNote ?? null,
            }));
          }
        },
      });

      const refreshed = await api.getProjectKeywords(selectedProject.id);
      setKeywords(refreshed);
      await onDataChanged();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setProgress((prev) =>
          prev ? { ...prev, running: false, lastMessage: 'Cola detenida por el usuario.' } : null,
        );
      } else {
        setError(err instanceof Error ? err.message : 'Error en la comprobación SERP');
        setProgress((prev) => (prev ? { ...prev, running: false } : null));
      }
    } finally {
      setCheckingKeywordId(null);
      abortRef.current = null;
    }
  }

  async function handleSyncGsc() {
    if (!selectedProject) return;
    setError(null);
    setGscSyncMessage(null);
    setSyncingGsc(true);
    try {
      const summary = await api.syncProjectGsc(selectedProject.id, {
        discoverNew: discoverNewGsc,
      });
      setGscSyncMessage(
        `GSC sincronizado (${summary.date_range.startDate} → ${summary.date_range.endDate}): ${summary.matched_keywords} actualizadas${
          summary.discovered_keywords > 0
            ? `, ${summary.discovered_keywords} nuevas descubiertas`
            : ''
        } (0 créditos SERP consumidos).`,
      );
      const refreshed = await api.getProjectKeywords(selectedProject.id);
      setKeywords(refreshed);
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error sincronizando Google Search Console');
    } finally {
      setSyncingGsc(false);
    }
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Cerrar error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {gscSyncMessage && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {gscSyncMessage}
          </span>
          <button type="button" onClick={() => setGscSyncMessage(null)} aria-label="Cerrar aviso">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Top Project Selector Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/90 bg-white px-4 py-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2">
            <label
              htmlFor="select-active-project"
              className="text-xs font-semibold uppercase tracking-wider text-slate-400"
            >
              Proyecto
            </label>
            <select
              id="select-active-project"
              value={selectedProject?.id ?? ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                if (nextId) setSelectedProjectId(nextId);
              }}
              disabled={projects.length === 0}
              className="min-w-[14rem] rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            >
              {projects.length === 0 ? (
                <option value="">Sin proyectos creados</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.domain})
                  </option>
                ))
              )}
            </select>
          </div>

          {selectedProject && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] uppercase dark:bg-slate-800 dark:text-slate-300">
                {selectedProject.country_code}/{selectedProject.language}
              </span>
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {selectedProject.location_name}
              </span>
              {selectedProject.gsc_site_url && (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 font-mono text-[11px] text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                  <CheckCircle2 className="h-3 w-3" />
                  {selectedProject.gsc_site_url}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {selectedProject && (
            <>
              <a
                id="btn-project-export-csv"
                href={api.projectExportCsvUrl(selectedProject.id)}
                download
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Descargar CSV con BOM UTF-8 compatible con Excel"
              >
                <Download className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                Exportar CSV
              </a>
              <button
                id="btn-project-report-pdf"
                type="button"
                onClick={() => setShowReportModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                title="Abrir vista previa de informe imprimible / PDF"
              >
                <FileText className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
                Informe PDF
              </button>
              <button
                id="btn-open-bulk-modal"
                type="button"
                onClick={() => setShowBulkModal(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                <ListPlus className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Añadir Keywords
              </button>
            </>
          )}
          <button
            id="btn-new-project"
            type="button"
            onClick={openNewProjectModal}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Nuevo Proyecto
          </button>
          {selectedProject && (
            <button
              type="button"
              onClick={() => handleDeleteProject(selectedProject.id)}
              className="rounded-lg border border-slate-200 p-2 text-slate-400 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600 dark:border-slate-700 dark:hover:border-rose-900 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
              title={`Eliminar proyecto ${selectedProject.name}`}
              aria-label={`Eliminar proyecto ${selectedProject.name}`}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </section>

      {!selectedProject ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white px-6 py-16 text-center dark:border-slate-800 dark:bg-slate-900">
          <Globe className="mx-auto h-10 w-10 text-slate-400" />
          <h2 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Crea tu primer proyecto SEO
          </h2>
          <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
            Configura un dominio, país, ciudad y propiedad opcional de Google Search Console para monitorizar rankings estilo Pro Rank Tracker.
          </p>
          <button
            type="button"
            onClick={openNewProjectModal}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Nuevo Proyecto
          </button>
        </div>
      ) : (
        <>
          {/* 6 KPI Cards */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Posición Media</span>
                <Target className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {kpis.avgPosition > 0 ? `#${kpis.avgPosition}` : '—'}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">Top 1–100</p>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Top 3</span>
                <Trophy className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                {kpis.top3}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">Podio Google</p>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Top 10</span>
                <Award className="h-3.5 w-3.5 text-sky-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-sky-600 tabular-nums dark:text-sky-400">
                {kpis.top10}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">1ª página</p>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Top 100</span>
                <Search className="h-3.5 w-3.5 text-slate-400" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                {kpis.top100}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                de {displayedKeywords.length} kws
              </p>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Subidas hoy</span>
                <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                +{kpis.gained}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">vs registro previo</p>
            </div>

            <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                <span>Bajadas hoy</span>
                <TrendingDown className="h-3.5 w-3.5 text-rose-500" />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-rose-600 tabular-nums dark:text-rose-400">
                -{kpis.dropped}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">vs registro previo</p>
            </div>
          </section>

          {/* 3-Button Tracking Action Bar */}
          <section className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  id="btn-check-due"
                  type="button"
                  disabled={Boolean(progress?.running) || displayedKeywords.length === 0}
                  onClick={() =>
                    runSseCheck(
                      `/projects/${selectedProject.id}/check-due`,
                      'Actualizar Pendientes (Ahorro)',
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-emerald-700 disabled:opacity-50"
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Actualizar Pendientes (Ahorro)</span>
                  <span className="rounded-full bg-white/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
                    {kpis.dueCount}
                  </span>
                </button>

                <button
                  id="btn-check-all"
                  type="button"
                  disabled={Boolean(progress?.running) || displayedKeywords.length === 0}
                  onClick={() =>
                    runSseCheck(
                      `/projects/${selectedProject.id}/check-all`,
                      'Actualizar Todas (SERP)',
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
                >
                  {progress?.running ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Play className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  )}
                  Actualizar Todas (SERP)
                </button>

                <button
                  id="btn-sync-gsc"
                  type="button"
                  disabled={syncingGsc || !selectedProject.gsc_site_url}
                  onClick={handleSyncGsc}
                  title={
                    selectedProject.gsc_site_url
                      ? `Sincronizar últimos 7 días de ${selectedProject.gsc_site_url}`
                      : 'Vincula una propiedad GSC en este proyecto para habilitar'
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-sky-700 disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingGsc ? 'animate-spin' : ''}`} />
                  {syncingGsc ? 'Sincronizando GSC...' : 'Sincronizar GSC (0 créditos)'}
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                {selectedProject.gsc_site_url && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                    <input
                      id="checkbox-gsc-discover"
                      type="checkbox"
                      checked={discoverNewGsc}
                      onChange={(e) => setDiscoverNewGsc(e.target.checked)}
                      className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                    />
                    Descubrir Top 30 GSC
                  </label>
                )}

                <button
                  id="btn-toggle-simulator"
                  type="button"
                  onClick={() => setSimulatorMode((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                    simulatorMode
                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                  title="Alternar entre Simulador JSON local (sin gastar créditos) y APIs SERP reales"
                >
                  <FlaskConical className="h-3.5 w-3.5" />
                  {simulatorMode ? 'Simulador Local' : 'APIs Reales'}
                </button>
              </div>
            </div>

            {/* Live SSE Progress Bar */}
            {progress && (
              <div className="mt-3.5 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/70">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    {progress.running ? (
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    )}
                    <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                      {progress.lastMessage}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {progress.current}/{progress.total} ({progress.percent}%)
                    </span>
                    {progress.running ? (
                      <button
                        type="button"
                        onClick={handleCancelCheck}
                        className="inline-flex items-center gap-1 rounded bg-rose-50 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300"
                      >
                        <Square className="h-2.5 w-2.5" />
                        Detener
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setProgress(null)}
                        className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                        aria-label="Cerrar progreso"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                {progress.failoverNote && (
                  <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                    {progress.failoverNote}
                  </p>
                )}
              </div>
            )}
          </section>

          {/* Advanced Keywords Table */}
          <section className="rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
            {/* Filters Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-3.5 dark:border-slate-800">
              <div className="relative flex-1 min-w-[14rem] max-w-md">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  id="input-filter-keywords"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Filtrar por keyword, URL o tag..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50/70 py-1.5 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-emerald-500 focus:bg-white dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  id="select-filter-priority"
                  value={priorityFilter}
                  onChange={(e) => setPriorityFilter(e.target.value as 'all' | PriorityLevel)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <option value="all">Prioridad: Todas</option>
                  <option value="high">Alta</option>
                  <option value="medium">Media</option>
                  <option value="low">Baja</option>
                </select>

                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[11px] dark:border-slate-700 dark:bg-slate-950">
                  {(
                    [
                      ['all', 'Todas'],
                      ['top3', 'Top 3'],
                      ['top10', 'Top 10'],
                      ['top100', 'Top 100'],
                      ['unranked', '>100'],
                    ] as Array<[RankBucketFilter, string]>
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setRankFilter(value)}
                      className={`rounded-md px-2.5 py-1 font-medium transition ${
                        rankFilter === value
                          ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-slate-100'
                          : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {loadingKeywords ? (
              <div className="flex items-center justify-center px-5 py-12 text-xs text-slate-500">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Cargando keywords desde SQLite...
              </div>
            ) : filteredKeywords.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                <Search className="mx-auto mb-2 h-7 w-7 text-slate-400" />
                {displayedKeywords.length === 0 ? (
                  <>
                    <p className="font-medium text-slate-700 dark:text-slate-200">
                      Este proyecto aún no tiene keywords monitorizadas
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowBulkModal(true)}
                      className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-emerald-700"
                    >
                      <ListPlus className="h-3.5 w-3.5" />
                      Añadir keywords en bloque
                    </button>
                  </>
                ) : (
                  <p>No hay keywords que coincidan con los filtros activos.</p>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Keyword</th>
                      <th className="px-3 py-3 font-semibold">Disp.</th>
                      <th className="px-3 py-3 font-semibold">Posición</th>
                      <th className="px-3 py-3 font-semibold">Var.</th>
                      <th className="px-3 py-3 font-semibold">Mejor</th>
                      <th className="px-3 py-3 font-semibold">URL Posicionada</th>
                      <th className="px-3 py-3 font-semibold">SERP</th>
                      <th className="px-3 py-3 font-semibold">Origen</th>
                      <th className="px-3 py-3 font-semibold">Prioridad</th>
                      <th className="px-3 py-3 font-semibold">Frecuencia</th>
                      <th className="px-4 py-3 font-semibold text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {filteredKeywords.map((kw) => {
                      const pos = kw.latest_position;
                      const delta = kw.position_change;
                      return (
                        <tr
                          key={kw.id}
                          className="group hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                        >
                          {/* Keyword (clickable for historical drawer) */}
                          <td className="px-4 py-3 max-w-[16rem]">
                            <button
                              type="button"
                              onClick={() => setHistoryKeyword(kw)}
                              className="text-left font-medium text-slate-900 hover:text-emerald-600 dark:text-slate-100 dark:hover:text-emerald-400"
                            >
                              {kw.term}
                            </button>
                            {kw.tags && (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {kw.tags
                                  .split(',')
                                  .map((t) => t.trim())
                                  .filter(Boolean)
                                  .map((tag) => (
                                    <span
                                      key={tag}
                                      className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                                    >
                                      <Tag className="h-2.5 w-2.5" />
                                      {tag}
                                    </span>
                                  ))}
                              </div>
                            )}
                          </td>

                          {/* Device */}
                          <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                            <span
                              className="inline-flex items-center gap-1 capitalize"
                              title={kw.device}
                            >
                              {kw.device === 'mobile' ? (
                                <Smartphone className="h-3.5 w-3.5 text-sky-500" />
                              ) : (
                                <Monitor className="h-3.5 w-3.5 text-slate-400" />
                              )}
                              <span className="hidden xl:inline">{kw.device}</span>
                            </span>
                          </td>

                          {/* Current Position Badge (Green Top 3, Blue Top 10, Gray >10) */}
                          <td className="px-3 py-3">
                            {pos === null || pos === undefined ? (
                              <span className="inline-flex rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-400 dark:bg-slate-800">
                                —
                              </span>
                            ) : pos === 0 ? (
                              <span className="inline-flex min-w-[2.5rem] justify-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-500 tabular-nums dark:bg-slate-800 dark:text-slate-400">
                                &gt;100
                              </span>
                            ) : pos <= 3 ? (
                              <span className="inline-flex min-w-[2.5rem] justify-center rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-xs font-bold text-emerald-700 tabular-nums dark:bg-emerald-500/20 dark:text-emerald-400">
                                #{pos}
                              </span>
                            ) : pos <= 10 ? (
                              <span className="inline-flex min-w-[2.5rem] justify-center rounded-md bg-sky-50 px-2 py-0.5 font-mono text-xs font-bold text-sky-700 tabular-nums dark:bg-sky-500/20 dark:text-sky-300">
                                #{pos}
                              </span>
                            ) : (
                              <span className="inline-flex min-w-[2.5rem] justify-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700 tabular-nums dark:bg-slate-800 dark:text-slate-300">
                                #{pos}
                              </span>
                            )}
                          </td>

                          {/* Variation vs previous check */}
                          <td className="px-3 py-3 font-mono tabular-nums whitespace-nowrap">
                            {delta === null || delta === undefined ? (
                              <span className="text-slate-400">—</span>
                            ) : delta > 0 ? (
                              <span className="inline-flex items-center gap-0.5 font-semibold text-emerald-600 dark:text-emerald-400">
                                <ArrowUpRight className="h-3.5 w-3.5" />+{delta}
                              </span>
                            ) : delta < 0 ? (
                              <span className="inline-flex items-center gap-0.5 font-semibold text-rose-600 dark:text-rose-400">
                                <ArrowDownRight className="h-3.5 w-3.5" />
                                {delta}
                              </span>
                            ) : (
                              <span className="text-slate-400">0</span>
                            )}
                          </td>

                          {/* Best historical position */}
                          <td className="px-3 py-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {kw.best_position ? `#${kw.best_position}` : '—'}
                          </td>

                          {/* Ranked URL */}
                          <td className="px-3 py-3 max-w-[13rem]">
                            {kw.latest_url_found ? (
                              <a
                                href={kw.latest_url_found}
                                target="_blank"
                                rel="noreferrer"
                                title={kw.latest_url_found}
                                className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-600 hover:text-emerald-600 dark:text-slate-300 dark:hover:text-emerald-400"
                              >
                                <span className="truncate max-w-[11rem]">
                                  {formatCompactUrl(kw.latest_url_found, selectedProject.domain)}
                                </span>
                                <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                              </a>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          {/* SERP Features (AI Overview + Featured Snippet icons) */}
                          <td className="px-3 py-3">
                            <div className="flex items-center gap-1.5">
                              {kw.latest_has_ai_overview && (
                                <span
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300"
                                  title="AI Overview presente en la SERP"
                                >
                                  <Sparkles className="h-3.5 w-3.5" />
                                </span>
                              )}
                              {kw.latest_has_featured_snippet && (
                                <span
                                  className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300"
                                  title="Featured Snippet presente en la SERP"
                                >
                                  <Award className="h-3.5 w-3.5" />
                                </span>
                              )}
                              {!kw.latest_has_ai_overview && !kw.latest_has_featured_snippet && (
                                <span className="text-slate-400">—</span>
                              )}
                            </div>
                          </td>

                          {/* Source badge (SERP or GSC) */}
                          <td className="px-3 py-3">
                            {kw.latest_source ? (
                              <span
                                className={`inline-flex rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                                  kw.latest_source === 'gsc'
                                    ? 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300'
                                    : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                                }`}
                              >
                                {kw.latest_source}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>

                          {/* Inline Priority Selector */}
                          <td className="px-3 py-3">
                            <select
                              aria-label={`Prioridad de ${kw.term}`}
                              value={kw.priority}
                              onChange={(e) =>
                                handleInlineUpdateKeyword(kw, {
                                  priority: e.target.value as PriorityLevel,
                                })
                              }
                              className={`rounded-md border px-2 py-1 text-[11px] font-medium outline-none transition ${
                                kw.priority === 'high'
                                  ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-500/15 dark:text-rose-300'
                                  : kw.priority === 'medium'
                                    ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/60 dark:bg-amber-500/15 dark:text-amber-300'
                                    : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              <option value="high">Alta</option>
                              <option value="medium">Media</option>
                              <option value="low">Baja</option>
                            </select>
                          </td>

                          {/* Inline Frequency Selector */}
                          <td className="px-3 py-3">
                            <select
                              aria-label={`Frecuencia de ${kw.term}`}
                              value={kw.check_frequency}
                              onChange={(e) =>
                                handleInlineUpdateKeyword(kw, {
                                  check_frequency: e.target.value as CheckFrequency,
                                })
                              }
                              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                            >
                              <option value="daily">Diaria</option>
                              <option value="weekly">Semanal</option>
                              <option value="manual">Manual</option>
                            </select>
                          </td>

                          {/* Row Actions */}
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setHistoryKeyword(kw)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-sky-50 hover:text-sky-600 dark:hover:bg-sky-500/15 dark:hover:text-sky-300"
                                title="Ver evolución histórica"
                                aria-label={`Ver histórico de ${kw.term}`}
                              >
                                <LineChartIcon className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={Boolean(progress?.running)}
                                onClick={() =>
                                  runSseCheck(`/keywords/${kw.id}/check`, kw.term, kw.id)
                                }
                                className="rounded-md p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 disabled:opacity-40 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-400"
                                title="Refrescar posición ahora (SERP)"
                                aria-label={`Refrescar ${kw.term}`}
                              >
                                {checkingKeywordId === kw.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <RefreshCw className="h-3.5 w-3.5" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteKeyword(kw.id)}
                                className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                                title="Eliminar keyword"
                                aria-label={`Eliminar keyword ${kw.term}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {/* Modal: Nuevo Proyecto */}
      {showProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setShowProjectModal(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={handleCreateProject}
            className="relative z-10 w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Crear Nuevo Proyecto SEO
              </h2>
              <button
                type="button"
                onClick={() => setShowProjectModal(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Nombre del proyecto *
                </label>
                <input
                  id="input-project-name"
                  type="text"
                  required
                  value={projName}
                  onChange={(e) => setProjName(e.target.value)}
                  placeholder="Ej. Mi Ecommerce España"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Dominio *
                </label>
                <input
                  id="input-project-domain"
                  type="text"
                  required
                  value={projDomain}
                  onChange={(e) => setProjDomain(e.target.value)}
                  placeholder="midominio.com"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  País (ISO)
                </label>
                <input
                  id="input-project-country"
                  type="text"
                  maxLength={4}
                  value={projCountry}
                  onChange={(e) => setProjCountry(e.target.value)}
                  placeholder="es"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs uppercase text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Idioma (hl)
                </label>
                <input
                  id="input-project-language"
                  type="text"
                  maxLength={5}
                  value={projLanguage}
                  onChange={(e) => setProjLanguage(e.target.value)}
                  placeholder="es"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs uppercase text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Ciudad / Ubicación Google
                </label>
                <input
                  id="input-project-location"
                  type="text"
                  value={projLocation}
                  onChange={(e) => setProjLocation(e.target.value)}
                  placeholder="Madrid, Spain"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Propiedad de Google Search Console (opcional)</span>
                  {loadingSites && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-sky-600">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Cargando propiedades...
                    </span>
                  )}
                </label>
                {gscSites.length > 0 ? (
                  <select
                    id="select-project-gsc"
                    value={projGscUrl}
                    onChange={(e) => setProjGscUrl(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="">Sin vincular a GSC</option>
                    {gscSites.map((s) => (
                      <option key={s.siteUrl} value={s.siteUrl}>
                        {s.siteUrl}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="input-project-gsc"
                    type="text"
                    value={projGscUrl}
                    onChange={(e) => setProjGscUrl(e.target.value)}
                    placeholder="sc-domain:midominio.com o https://midominio.com/"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                )}
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowProjectModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                id="btn-submit-project"
                type="submit"
                disabled={savingProject}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {savingProject ? 'Creando...' : 'Crear Proyecto'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Añadir Keywords en Bloque */}
      {showBulkModal && selectedProject && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setShowBulkModal(false)}
            aria-hidden="true"
          />
          <form
            onSubmit={handleBulkAddKeywords}
            className="relative z-10 w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Añadir Keywords en Bloque
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Proyecto <span className="font-semibold">{selectedProject.name}</span> ({selectedProject.domain})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-medium text-slate-700 dark:text-slate-300">
                  <span>Pega 1 keyword por línea *</span>
                  <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                    {parsedBulkLines.length} {parsedBulkLines.length === 1 ? 'keyword' : 'keywords'}
                  </span>
                </label>
                <textarea
                  id="textarea-bulk-keywords"
                  rows={6}
                  required
                  value={bulkTermsText}
                  onChange={(e) => setBulkTermsText(e.target.value)}
                  placeholder={'agencia seo madrid\nauditoria seo tecnica\nconsultor posicionamiento web'}
                  className="w-full rounded-lg border border-slate-200 bg-white p-3 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Dispositivo
                  </label>
                  <select
                    id="select-bulk-device"
                    value={bulkDevice}
                    onChange={(e) => setBulkDevice(e.target.value as DeviceType)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="desktop">Desktop</option>
                    <option value="mobile">Mobile</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Prioridad
                  </label>
                  <select
                    id="select-bulk-priority"
                    value={bulkPriority}
                    onChange={(e) => setBulkPriority(e.target.value as PriorityLevel)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="high">Alta</option>
                    <option value="medium">Media</option>
                    <option value="low">Baja</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Frecuencia
                  </label>
                  <select
                    id="select-bulk-frequency"
                    value={bulkFrequency}
                    onChange={(e) => setBulkFrequency(e.target.value as CheckFrequency)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  >
                    <option value="daily">Diaria</option>
                    <option value="weekly">Semanal</option>
                    <option value="manual">Manual</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tags (opcional, separadas por coma)
                </label>
                <input
                  id="input-bulk-tags"
                  type="text"
                  value={bulkTags}
                  onChange={(e) => setBulkTags(e.target.value)}
                  placeholder="transaccional, servicios, madrid"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                id="btn-submit-bulk-keywords"
                type="submit"
                disabled={savingBulk || parsedBulkLines.length === 0}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {savingBulk
                  ? 'Importando...'
                  : `Importar ${parsedBulkLines.length} keyword${parsedBulkLines.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Historical Evolution Side Drawer */}
      <KeywordHistoryDrawer
        keyword={historyKeyword}
        projectDomain={selectedProject?.domain ?? ''}
        theme={theme}
        onClose={() => setHistoryKeyword(null)}
      />

      {/* Agency Printable PDF Report Modal */}
      {showReportModal && selectedProject && (
        <ProjectReportModal
          project={selectedProject}
          onClose={() => setShowReportModal(false)}
        />
      )}
    </div>
  );
}
