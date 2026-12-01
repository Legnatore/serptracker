import {
  CheckCircle2,
  ExternalLink,
  Gauge,
  Globe,
  KeyRound,
  Layers,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';
import type { ApiProvider, GscCredentialsStatus, GscSite, ProviderName } from '../types';

interface ApiGscViewProps {
  providers: ApiProvider[];
  gscStatus: GscCredentialsStatus | null;
  onDataChanged: () => Promise<void>;
}

const PROVIDER_META: Record<
  ProviderName,
  { name: string; defaultLimit: number; note: string; badge: string }
> = {
  cloro: {
    name: 'Cloro',
    defaultLimit: 250,
    note: 'API SERP rápida con soporte de AI Overview y geolocalización.',
    badge: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  },
  serpstack: {
    name: 'SerpStack',
    defaultLimit: 100,
    note: 'Capa gratuita mensual (100 req/mes) con resultados estructurados.',
    badge: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
  scraperapi: {
    name: 'ScraperAPI',
    defaultLimit: 1000,
    note: 'Endpoint estructurado Google Search sin gestionar proxies.',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
  scrapingdog: {
    name: 'Scrapingdog',
    defaultLimit: 1000,
    note: 'SERP API Google con soporte móvil y detección de AI Overview.',
    badge: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
  },
};

export function ApiGscView({ providers, gscStatus, onDataChanged }: ApiGscViewProps) {
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Add / Edit Provider Form State
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [label, setLabel] = useState('');
  const [providerName, setProviderName] = useState<ProviderName>('cloro');
  const [apiKey, setApiKey] = useState('');
  const [monthlyLimit, setMonthlyLimit] = useState(250);
  const [usedThisMonth, setUsedThisMonth] = useState(0);
  const [resetDay, setResetDay] = useState(1);
  const [priorityOrder, setPriorityOrder] = useState(providers.length + 1);
  const [isActive, setIsActive] = useState(true);
  const [savingProvider, setSavingProvider] = useState(false);

  // GSC OAuth2 state
  const [clientIdDraft, setClientIdDraft] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState('');
  const [savingGsc, setSavingGsc] = useState(false);
  const [loadingAuthUrl, setLoadingAuthUrl] = useState(false);
  const [gscSites, setGscSites] = useState<GscSite[]>([]);
  const [loadingSites, setLoadingSites] = useState(false);

  const clientId = clientIdDraft ?? gscStatus?.credentials?.client_id ?? '';

  function openCreateForm() {
    setEditingId(null);
    setLabel('');
    setProviderName('cloro');
    setApiKey('');
    setMonthlyLimit(PROVIDER_META.cloro.defaultLimit);
    setUsedThisMonth(0);
    setResetDay(1);
    setPriorityOrder(providers.length + 1);
    setIsActive(true);
    setShowForm(true);
  }

  function openEditForm(provider: ApiProvider) {
    setEditingId(provider.id);
    setLabel(provider.label);
    setProviderName(provider.provider_name);
    setApiKey('');
    setMonthlyLimit(provider.monthly_limit);
    setUsedThisMonth(provider.used_this_month);
    setResetDay(provider.reset_day);
    setPriorityOrder(provider.priority_order);
    setIsActive(provider.is_active);
    setShowForm(true);
  }

  function handleProviderTypeChange(next: ProviderName) {
    setProviderName(next);
    if (editingId === null) {
      setMonthlyLimit(PROVIDER_META[next].defaultLimit);
    }
  }

  async function handleSubmitProvider(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingProvider(true);
    try {
      if (editingId !== null) {
        await api.updateProvider(editingId, {
          label,
          provider_name: providerName,
          ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
          monthly_limit: monthlyLimit,
          used_this_month: usedThisMonth,
          reset_day: resetDay,
          priority_order: priorityOrder,
          is_active: isActive,
        });
        setSuccessMsg(`Proveedor "${label}" actualizado correctamente.`);
      } else {
        await api.createProvider({
          label: label || `${PROVIDER_META[providerName].name} #${providers.length + 1}`,
          provider_name: providerName,
          api_key: apiKey,
          monthly_limit: monthlyLimit,
          used_this_month: usedThisMonth,
          reset_day: resetDay,
          priority_order: priorityOrder,
          is_active: isActive,
        });
        setSuccessMsg('Nueva API Key añadida al pool de rotación.');
      }

      setShowForm(false);
      setEditingId(null);
      setApiKey('');
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar el proveedor');
    } finally {
      setSavingProvider(false);
    }
  }

  async function handleToggleProvider(provider: ApiProvider) {
    setError(null);
    try {
      await api.updateProvider(provider.id, { is_active: !provider.is_active });
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cambiar el estado');
    }
  }

  async function handleResetUsage(provider: ApiProvider) {
    setError(null);
    try {
      await api.updateProvider(provider.id, { used_this_month: 0 });
      setSuccessMsg(`Consumo mensual de "${provider.label}" reiniciado a 0.`);
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo reiniciar el consumo');
    }
  }

  async function handleDeleteProvider(id: number) {
    setError(null);
    try {
      await api.deleteProvider(id);
      if (editingId === id) {
        setShowForm(false);
        setEditingId(null);
      }
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo eliminar el proveedor');
    }
  }

  async function handleSaveGsc(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);
    setSavingGsc(true);
    try {
      await api.saveGscCredentials({
        client_id: clientId,
        client_secret: clientSecret,
      });
      setClientSecret('');
      setSuccessMsg('Credenciales OAuth2 guardadas. Pulsa "Conectar con Google" para autorizar.');
      await onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al guardar credenciales GSC');
    } finally {
      setSavingGsc(false);
    }
  }

  async function handleConnectGoogle() {
    setError(null);
    setLoadingAuthUrl(true);
    try {
      const { auth_url } = await api.getGscAuthUrl();
      window.location.href = auth_url;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar la autorización OAuth2');
      setLoadingAuthUrl(false);
    }
  }

  async function handleLoadGscSites() {
    setError(null);
    setLoadingSites(true);
    try {
      const { sites } = await api.getGscSites();
      setGscSites(sites);
      if (sites.length === 0) {
        setSuccessMsg('Conectado, pero no se encontraron propiedades verificadas en Search Console.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error cargando propiedades verificadas');
    } finally {
      setLoadingSites(false);
    }
  }

  const activeProviders = providers.filter((p) => p.is_active);
  const totalLimit = activeProviders.reduce((acc, p) => acc + p.monthly_limit, 0);
  const totalUsed = activeProviders.reduce((acc, p) => acc + p.used_this_month, 0);
  const totalRemaining = Math.max(0, totalLimit - totalUsed);
  const usedPct = totalLimit > 0 ? Math.min(100, Math.round((totalUsed / totalLimit) * 100)) : 0;
  const remainingPct = totalLimit > 0 ? Math.max(0, 100 - usedPct) : 0;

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

      {successMsg && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg(null)} aria-label="Cerrar aviso">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Global Free Credits Capacity Bar */}
      <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400">
              <Gauge className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Capacidad Global de Créditos Gratuitos (Mes Actual)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Suma automática de todas las API Keys activas con failover 429/403 y auto-reset mensual.
              </p>
            </div>
          </div>

          <div className="flex items-baseline gap-6">
            <div className="text-right">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Disponibles
              </div>
              <div className="font-mono text-2xl font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                {totalRemaining.toLocaleString('es-ES')}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Consumidos / Total
              </div>
              <div className="font-mono text-sm font-semibold text-slate-700 tabular-nums dark:text-slate-200">
                {totalUsed.toLocaleString('es-ES')} / {totalLimit.toLocaleString('es-ES')}
              </div>
            </div>
          </div>
        </div>

        {/* Capacity Progress Bar */}
        <div className="mt-4">
          <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                remainingPct <= 15
                  ? 'bg-rose-500'
                  : remainingPct <= 35
                    ? 'bg-amber-500'
                    : 'bg-emerald-500'
              }`}
              style={{ width: `${totalLimit > 0 ? remainingPct : 0}%` }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              <strong className="font-mono text-slate-800 dark:text-slate-200">{remainingPct}%</strong> libre
              ({activeProviders.length} de {providers.length} claves activas)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {(['cloro', 'serpstack', 'scraperapi', 'scrapingdog'] as ProviderName[]).map((name) => {
                const avail = activeProviders
                  .filter((p) => p.provider_name === name)
                  .reduce((sum, p) => sum + Math.max(0, p.monthly_limit - p.used_this_month), 0);
                return (
                  <span
                    key={name}
                    className={`rounded-md px-2 py-0.5 font-mono text-[11px] ${PROVIDER_META[name].badge}`}
                  >
                    {PROVIDER_META[name].name}: {avail}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* API Providers Table + Add/Edit Form */}
      <section className="rounded-xl border border-slate-200/90 bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 px-5 py-4 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Pool de API Keys SERP (Rotación por prioridad)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Se consulta primero el menor orden de prioridad con cuota disponible. Ante HTTP 429/403 salta automáticamente.
            </p>
          </div>
          <button
            id="btn-add-provider"
            type="button"
            onClick={() => (showForm && editingId === null ? setShowForm(false) : openCreateForm())}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-emerald-700"
          >
            <Plus className="h-4 w-4" />
            Añadir API Key
          </button>
        </div>

        {showForm && (
          <form
            onSubmit={handleSubmitProvider}
            className="border-b border-slate-200/80 bg-slate-50/70 p-5 dark:border-slate-800 dark:bg-slate-950/50"
          >
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-700 dark:text-slate-300">
                {editingId !== null ? 'Editar proveedor API' : 'Nueva API Key SERP'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowForm(false);
                  setEditingId(null);
                }}
                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Proveedor
                </label>
                <select
                  id="select-provider-name"
                  value={providerName}
                  onChange={(e) => handleProviderTypeChange(e.target.value as ProviderName)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="cloro">Cloro</option>
                  <option value="serpstack">SerpStack</option>
                  <option value="scraperapi">ScraperAPI</option>
                  <option value="scrapingdog">Scrapingdog</option>
                </select>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {PROVIDER_META[providerName].note}
                </p>
              </div>
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Etiqueta identificativa *
                </label>
                <input
                  id="input-provider-label"
                  type="text"
                  required
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Ej. Cloro Cuenta #1"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="lg:col-span-2">
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  API Key {editingId !== null ? '(vacío para mantener actual)' : '*'}
                </label>
                <input
                  id="input-provider-key"
                  type="password"
                  required={editingId === null}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={editingId !== null ? '•••••••• (sin cambios)' : 'sk_live_...'}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Límite mensual
                </label>
                <input
                  id="input-provider-limit"
                  type="number"
                  min={1}
                  value={monthlyLimit}
                  onChange={(e) => setMonthlyLimit(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Consumo actual
                </label>
                <input
                  id="input-provider-used"
                  type="number"
                  min={0}
                  value={usedThisMonth}
                  onChange={(e) => setUsedThisMonth(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Día reinicio (1-31)
                </label>
                <input
                  id="input-provider-reset"
                  type="number"
                  min={1}
                  max={31}
                  value={resetDay}
                  onChange={(e) => setResetDay(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Prioridad (1 = 1ª)
                </label>
                <input
                  id="input-provider-priority"
                  type="number"
                  min={1}
                  value={priorityOrder}
                  onChange={(e) => setPriorityOrder(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="lg:col-span-2 flex items-end justify-between gap-2 pb-0.5">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  Clave activa
                </label>
                <button
                  id="btn-submit-provider"
                  type="submit"
                  disabled={savingProvider}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  {savingProvider
                    ? 'Guardando...'
                    : editingId !== null
                      ? 'Actualizar clave'
                      : 'Guardar API Key'}
                </button>
              </div>
            </div>
          </form>
        )}

        {providers.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            <KeyRound className="mx-auto mb-2 h-7 w-7 text-slate-400" />
            <p className="font-medium text-slate-700 dark:text-slate-200">
              No hay API Keys SERP configuradas todavía
            </p>
            <p className="mt-1 max-w-md mx-auto">
              Añade tus cuentas gratuitas de Cloro, SerpStack, ScraperAPI o Scrapingdog para sumar créditos sin pagar proxies.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500 dark:bg-slate-950/60 dark:text-slate-400">
                <tr>
                  <th className="px-5 py-3 font-semibold">Orden</th>
                  <th className="px-4 py-3 font-semibold">Etiqueta / Proveedor</th>
                  <th className="px-4 py-3 font-semibold">API Key</th>
                  <th className="px-4 py-3 font-semibold">Consumo / Límite</th>
                  <th className="px-4 py-3 font-semibold">Reinicio</th>
                  <th className="px-4 py-3 font-semibold">Estado</th>
                  <th className="px-5 py-3 font-semibold text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800">
                {providers.map((provider) => {
                  const pct =
                    provider.monthly_limit > 0
                      ? Math.min(100, Math.round((provider.used_this_month / provider.monthly_limit) * 100))
                      : 0;
                  const remaining = Math.max(0, provider.monthly_limit - provider.used_this_month);
                  return (
                    <tr key={provider.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-3.5">
                        <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-slate-100 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                          #{provider.priority_order}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {provider.label}
                        </div>
                        <span
                          className={`mt-1 inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${PROVIDER_META[provider.provider_name].badge}`}
                        >
                          {PROVIDER_META[provider.provider_name].name}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {provider.api_key_masked}
                      </td>
                      <td className="px-4 py-3.5 min-w-[11rem]">
                        <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                          <span className="text-slate-700 dark:text-slate-200">
                            {provider.used_this_month} / {provider.monthly_limit}
                          </span>
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {remaining} libres
                          </span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div
                            className={`h-full rounded-full ${
                              pct >= 90 ? 'bg-rose-500' : pct >= 70 ? 'bg-amber-500' : 'bg-emerald-500'
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-slate-600 dark:text-slate-300">
                        Día {provider.reset_day}
                      </td>
                      <td className="px-4 py-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggleProvider(provider)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                            provider.is_active
                              ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-400'
                              : 'bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-400'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              provider.is_active ? 'bg-emerald-500' : 'bg-slate-400'
                            }`}
                          />
                          {provider.is_active ? 'Activa' : 'Pausada'}
                        </button>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEditForm(provider)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                            title="Editar proveedor"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleResetUsage(provider)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-amber-50 hover:text-amber-600 dark:hover:bg-amber-500/15 dark:hover:text-amber-300"
                            title="Reiniciar consumo a 0"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteProvider(provider.id)}
                            className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-500/15 dark:hover:text-rose-400"
                            title="Eliminar proveedor"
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

      {/* Google Search Console Card */}
      <section className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4.5 w-4.5 text-sky-600 dark:text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Google Search Console (OAuth 2.0)
              </h2>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Obtén posiciones reales, clics e impresiones ilimitadas sin gastar créditos de APIs SERP.
            </p>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${
              gscStatus?.connected
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400'
                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                gscStatus?.connected ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
            />
            {gscStatus?.connected ? 'Conectado' : 'Desconectado'}
          </span>
        </div>

        <form onSubmit={handleSaveGsc} className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Client ID *
            </label>
            <input
              id="input-gsc-client-id"
              type="text"
              required
              value={clientId}
              onChange={(e) => setClientIdDraft(e.target.value)}
              placeholder="1234567890-xxxx.apps.googleusercontent.com"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Client Secret *
            </label>
            <input
              id="input-gsc-client-secret"
              type="password"
              required
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder={
                gscStatus?.credentials?.has_client_secret
                  ? '•••••••• (introduce para actualizar)'
                  : 'GOCSPX-...'
              }
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 font-mono text-xs text-slate-900 outline-none focus:border-sky-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Redirect URI autorizada:{' '}
              <code className="font-mono text-slate-700 dark:text-slate-300">
                http://localhost:3001/api/gsc/callback
              </code>
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                id="btn-save-gsc"
                type="submit"
                disabled={savingGsc}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {savingGsc ? 'Guardando...' : 'Guardar credenciales'}
              </button>
              <button
                id="btn-gsc-oauth"
                type="button"
                disabled={!gscStatus?.configured || loadingAuthUrl}
                onClick={handleConnectGoogle}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-medium text-white transition hover:bg-sky-700 disabled:opacity-50"
              >
                {loadingAuthUrl ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ExternalLink className="h-3.5 w-3.5" />
                )}
                Conectar con Google
              </button>
            </div>
          </div>
        </form>

        {/* Verified GSC Properties */}
        {gscStatus?.connected && (
          <div className="mt-5 border-t border-slate-200/80 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Propiedades verificadas en Search Console
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Disponibles automáticamente en el selector de creación de proyectos.
                </p>
              </div>
              <button
                id="btn-load-gsc-sites"
                type="button"
                disabled={loadingSites}
                onClick={handleLoadGscSites}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {loadingSites ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Globe className="h-3.5 w-3.5" />
                )}
                Cargar propiedades
              </button>
            </div>

            {gscSites.length > 0 && (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {gscSites.map((site) => (
                  <div
                    key={site.siteUrl}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <span className="font-mono text-slate-800 truncate dark:text-slate-200">
                      {site.siteUrl}
                    </span>
                    <span className="shrink-0 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700 dark:bg-sky-500/15 dark:text-sky-300">
                      {site.type === 'domain' ? 'Dominio' : 'URL'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
