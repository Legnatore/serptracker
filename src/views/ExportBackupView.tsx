import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  FileJson,
  FileSpreadsheet,
  HardDrive,
  Loader2,
  RotateCcw,
  Table2,
  Upload,
  X,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '../lib/api';
import type { BackupRestoreResult, HealthResponse } from '../types';

interface ExportBackupViewProps {
  health: HealthResponse | null;
  onDataChanged: () => Promise<void>;
}

interface ParsedBackupPreview {
  fileName: string;
  exportedAt: string | null;
  counts: {
    projects: number;
    keywords: number;
    rankings: number;
    api_providers: number;
  };
  raw: Record<string, unknown>;
}

const SCHEMA_TABLES = [
  {
    name: 'projects',
    columns: 'id, name, domain, country_code, language, location_name, gsc_site_url, created_at',
    role: 'Dominios monitorizados, geolocalización de Google y vinculación con propiedad GSC.',
  },
  {
    name: 'keywords',
    columns:
      'id, project_id, term, device, target_url, tags, priority, check_frequency, last_checked_at, created_at',
    role: 'Palabras clave por proyecto con dispositivo, prioridad y cadencia de chequeo.',
  },
  {
    name: 'rankings',
    columns:
      'id, keyword_id, position, url_found, clicks, impressions, has_ai_overview, has_featured_snippet, source, checked_at',
    role: 'Serie histórica de posiciones SERP y métricas GSC con detección de SERP features.',
  },
  {
    name: 'api_providers',
    columns:
      'id, label, provider_name, api_key, monthly_limit, used_this_month, reset_day, priority_order, is_active, last_reset_at',
    role: 'Pool de APIs gratuitas (cloro, serpstack, scraperapi, scrapingdog) con control de cuota.',
  },
  {
    name: 'gsc_credentials',
    columns: 'id, client_id, client_secret, refresh_token, updated_at',
    role: 'Credenciales OAuth 2.0 locales para sincronización con Google Search Console.',
  },
];

function formatBytes(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function ExportBackupView({ health, onDataChanged }: ExportBackupViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [preview, setPreview] = useState<ParsedBackupPreview | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setError(null);
    setRestoreResult(null);
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const tables = (parsed.tables || parsed) as Record<string, unknown>;

      if (
        !Array.isArray(tables?.projects) ||
        !Array.isArray(tables?.keywords) ||
        !Array.isArray(tables?.rankings) ||
        !Array.isArray(tables?.api_providers)
      ) {
        throw new Error(
          'El archivo JSON no tiene la estructura válida de SERPTracker Pro (tables: projects, keywords, rankings, api_providers).',
        );
      }

      setPreview({
        fileName: file.name,
        exportedAt: typeof parsed.exported_at === 'string' ? parsed.exported_at : null,
        counts: {
          projects: tables.projects.length,
          keywords: tables.keywords.length,
          rankings: tables.rankings.length,
          api_providers: tables.api_providers.length,
        },
        raw: parsed,
      });
    } catch (err) {
      setPreview(null);
      setError(err instanceof Error ? err.message : 'No se pudo leer el archivo JSON de backup.');
    } finally {
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleConfirmRestore() {
    if (!preview) return;
    setError(null);
    setRestoring(true);
    try {
      const result = await api.restoreBackup(preview.raw);
      setRestoreResult(result);
      setPreview(null);
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error restaurando el backup JSON.');
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="space-y-6">
      {error && (
        <div className="flex items-center justify-between rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Cerrar error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {restoreResult && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            Backup restaurado correctamente: {restoreResult.counts.projects} proyectos,{' '}
            {restoreResult.counts.keywords} keywords, {restoreResult.counts.rankings} rankings y{' '}
            {restoreResult.counts.api_providers} proveedores API.
          </span>
          <button type="button" onClick={() => setRestoreResult(null)} aria-label="Cerrar aviso">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Primary Backup & Restore Actions */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Full JSON Backup Card */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <FileJson className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Backup Completo de Datos (.json)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Exporta en un único archivo portable las 4 tablas operativas de SQLite:{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">projects</code>,{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">keywords</code>,{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">rankings</code> y{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">api_providers</code>.
            </p>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <a
              id="link-export-json"
              href={api.exportJsonUrl}
              download="serptracker-backup.json"
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-emerald-700"
            >
              <Download className="h-4 w-4" />
              Descargar Backup Completo (.json)
            </a>
            <a
              id="link-backup-sqlite"
              href={api.backupSqliteUrl}
              download="serptracker.db"
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <HardDrive className="h-3.5 w-3.5" />
              SQLite .db ({formatBytes(health?.database.size_bytes ?? 0)})
            </a>
          </div>
        </div>

        {/* Restore Backup Card */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
          <div>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400">
              <RotateCcw className="h-5 w-5" />
            </div>
            <h2 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">
              Restaurar Backup (.json)
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              Importa un archivo de backup previo para migrar de máquina o recuperar todo tu histórico de proyectos, keywords, rankings y APIs en una transacción atómica.
            </p>
          </div>

          <input
            ref={fileInputRef}
            id="input-restore-backup-file"
            type="file"
            accept=".json,application/json"
            onChange={handleFileSelected}
            className="hidden"
          />

          {!preview ? (
            <div className="mt-5">
              <button
                id="btn-restore-backup"
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white shadow-2xs transition hover:bg-sky-700"
              >
                <Upload className="h-4 w-4" />
                Restaurar Backup
              </button>
            </div>
          ) : (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5 text-xs dark:border-amber-900/60 dark:bg-amber-950/30">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 font-semibold text-amber-900 dark:text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span className="truncate">{preview.fileName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="text-amber-700 hover:text-amber-900 dark:text-amber-400"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-amber-800 dark:text-amber-200/80">
                Esto reemplazará los datos actuales por:{' '}
                <strong className="font-mono">{preview.counts.projects}</strong> proyectos,{' '}
                <strong className="font-mono">{preview.counts.keywords}</strong> keywords,{' '}
                <strong className="font-mono">{preview.counts.rankings}</strong> rankings y{' '}
                <strong className="font-mono">{preview.counts.api_providers}</strong> APIs.
              </p>
              <div className="mt-3 flex items-center gap-2">
                <button
                  id="btn-confirm-restore-backup"
                  type="button"
                  disabled={restoring}
                  onClick={handleConfirmRestore}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-amber-700 disabled:opacity-60"
                >
                  {restoring ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Database className="h-3.5 w-3.5" />
                  )}
                  {restoring ? 'Restaurando...' : 'Confirmar restauración'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-lg border border-amber-300 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:text-amber-200 dark:hover:bg-amber-900/40"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Global CSV Export Card */}
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Exportación Global CSV (UTF-8 con BOM para Excel)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Descarga el histórico completo de todos los proyectos en formato CSV compatible con Excel (tildes y eñes preservadas) y Looker Studio.
            </p>
          </div>
        </div>
        <a
          id="link-export-csv"
          href={api.exportCsvUrl}
          download="serptracker-rankings.csv"
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
        >
          <Download className="h-3.5 w-3.5" />
          Descargar CSV Global
        </a>
      </section>

      {/* SQLite Schema Status */}
      <section className="rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Table2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Esquema SQLite verificado ({health?.database.tables.length ?? 5} tablas)
            </h2>
          </div>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
            {health?.database.engine ?? 'sqlite (better-sqlite3)'} · WAL mode
          </span>
        </div>

        <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
          {SCHEMA_TABLES.map((table) => {
            const exists = health ? health.database.tables.includes(table.name) : true;
            return (
              <div key={table.name} className="px-5 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {table.name}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                      exists
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                        : 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-400'
                    }`}
                  >
                    {exists ? 'Activa' : 'Pendiente'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{table.role}</p>
                <p className="mt-1.5 font-mono text-[11px] text-slate-600 dark:text-slate-400 break-words">
                  {table.columns}
                </p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
