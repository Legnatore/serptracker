import db from '../db.js';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * ONE_DAY_MS;
const DEFAULT_REQUEST_TIMEOUT_MS = 25_000;
const DEFAULT_BATCH_DELAY_MS = 1_000;

export class QuotaExhaustedError extends Error {
  constructor(message, { statusCode = 429, providerName, details = null } = {}) {
    super(message);
    this.name = 'QuotaExhaustedError';
    this.statusCode = statusCode;
    this.providerName = providerName;
    this.details = details;
  }
}

export class ProviderRequestError extends Error {
  constructor(message, { statusCode = 500, providerName, details = null } = {}) {
    super(message);
    this.name = 'ProviderRequestError';
    this.statusCode = statusCode;
    this.providerName = providerName;
    this.details = details;
  }
}

function daysInMonthUTC(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/**
 * Returns the UTC start timestamp of the current billing cycle for a given reset_day (1-31).
 */
export function getCurrentCycleStart(now, resetDay) {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const clampedThisMonth = Math.min(Math.max(1, Number(resetDay) || 1), daysInMonthUTC(year, month));
  const thisMonthCycleStart = new Date(Date.UTC(year, month, clampedThisMonth, 0, 0, 0, 0));

  if (now.getTime() >= thisMonthCycleStart.getTime()) {
    return thisMonthCycleStart;
  }

  const prevYear = month === 0 ? year - 1 : year;
  const prevMonth = month === 0 ? 11 : month - 1;
  const clampedPrevMonth = Math.min(
    Math.max(1, Number(resetDay) || 1),
    daysInMonthUTC(prevYear, prevMonth),
  );
  return new Date(Date.UTC(prevYear, prevMonth, clampedPrevMonth, 0, 0, 0, 0));
}

/**
 * 1. Auto-reset mensual:
 * Verifica antes de cada rastreo si la fecha actual ha superado el reset_day respecto
 * al ciclo/mes anterior en cada fila de api_providers y reinicia used_this_month = 0.
 */
export function resetMonthlyQuotasIfDue(database = db, now = new Date()) {
  const providers = database
    .prepare('SELECT id, label, provider_name, used_this_month, reset_day, last_reset_at FROM api_providers')
    .all();

  const nowIso = now.toISOString();
  const resetIds = [];
  const updateStmt = database.prepare(
    'UPDATE api_providers SET used_this_month = 0, last_reset_at = ? WHERE id = ?',
  );

  const tx = database.transaction(() => {
    for (const provider of providers) {
      const cycleStart = getCurrentCycleStart(now, provider.reset_day);
      let shouldReset = false;

      if (provider.last_reset_at) {
        const lastResetDate = new Date(provider.last_reset_at);
        if (Number.isNaN(lastResetDate.getTime()) || lastResetDate.getTime() < cycleStart.getTime()) {
          shouldReset = true;
        }
      } else {
        // Legacy row without last_reset_at: reset if we have reached/passed this month's reset_day
        const thisMonthSafeDay = Math.min(
          Math.max(1, Number(provider.reset_day) || 1),
          daysInMonthUTC(now.getUTCFullYear(), now.getUTCMonth()),
        );
        const thisMonthResetDate = new Date(
          Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), thisMonthSafeDay, 0, 0, 0, 0),
        );
        if (now.getTime() >= thisMonthResetDate.getTime()) {
          shouldReset = true;
        }
      }

      if (shouldReset) {
        updateStmt.run(nowIso, provider.id);
        resetIds.push({
          id: provider.id,
          label: provider.label,
          provider_name: provider.provider_name,
          previous_used: provider.used_this_month,
          reset_day: provider.reset_day,
        });
      }
    }
  });

  tx();
  return resetIds;
}

/**
 * Normaliza un dominio o URL eliminando protocolo, www., rutas, query params y barras finales.
 */
export function normalizeDomain(input) {
  if (!input || typeof input !== 'string') return '';
  let value = input.trim().toLowerCase();
  if (!value) return '';

  // Ensure URL parser can extract hostname cleanly even if protocol is missing
  try {
    const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    const parsed = new URL(candidate);
    value = parsed.hostname.toLowerCase();
  } catch {
    value = value
      .replace(/^https?:\/\//i, '')
      .replace(/[/?#].*$/, '')
      .replace(/:\d+$/, '');
  }

  return value.replace(/^www\./i, '').replace(/\/+$/, '');
}

export function domainMatches(resultUrl, projectDomain) {
  const cleanTarget = normalizeDomain(projectDomain);
  const cleanResultHost = normalizeDomain(resultUrl);
  if (!cleanTarget || !cleanResultHost) return false;
  return cleanResultHost === cleanTarget || cleanResultHost.endsWith(`.${cleanTarget}`);
}

function isTruthyFeature(value) {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return Boolean(value);
}

/**
 * 4. Normalización y parsing de resultados SERP (posiciones 1 a 100):
 * Extrae position (0 si no está en top 100), url_found, has_ai_overview y has_featured_snippet.
 */
export function parseSerpResults(rawPayload, projectDomain) {
  const payload = rawPayload && typeof rawPayload === 'object' ? rawPayload : {};
  const nested = payload.result || payload.data || payload.results || {};

  const organicCandidates =
    payload.organic_results ||
    payload.organicResults ||
    (Array.isArray(payload.results) ? payload.results : null) ||
    nested.organic_results ||
    nested.organicResults ||
    nested.organic ||
    [];

  const organicList = Array.isArray(organicCandidates) ? organicCandidates : [];

  // Detect 0-indexed positions (e.g. ScraperAPI occasionally starts at position: 0)
  const usesZeroBasedPosition =
    organicList.length > 0 &&
    typeof organicList[0]?.position === 'number' &&
    organicList[0].position === 0;

  let position = 0;
  let urlFound = null;

  for (let i = 0; i < organicList.length; i += 1) {
    const item = organicList[i];
    if (!item || typeof item !== 'object') continue;

    const rawPos =
      typeof item.position === 'number'
        ? usesZeroBasedPosition
          ? item.position + 1
          : item.position
        : typeof item.rank === 'number'
          ? item.rank
          : i + 1;

    if (rawPos < 1 || rawPos > 100) continue;

    const candidateUrl = item.url || item.link || item.href || item.displayed_link || null;
    if (!candidateUrl) continue;

    if (domainMatches(candidateUrl, projectDomain)) {
      position = Math.round(rawPos);
      urlFound = candidateUrl;
      break;
    }
  }

  const hasAiOverview =
    isTruthyFeature(payload.ai_overview) ||
    isTruthyFeature(payload.aiOverview) ||
    isTruthyFeature(payload.has_ai_overview) ||
    isTruthyFeature(payload.sge) ||
    isTruthyFeature(payload.ai_snapshot) ||
    isTruthyFeature(nested.ai_overview) ||
    isTruthyFeature(nested.aiOverview) ||
    isTruthyFeature(nested.has_ai_overview);

  const hasFeaturedSnippet =
    isTruthyFeature(payload.featured_snippet) ||
    isTruthyFeature(payload.featuredSnippet) ||
    isTruthyFeature(payload.has_featured_snippet) ||
    isTruthyFeature(payload.answer_box) ||
    isTruthyFeature(payload.answerBox) ||
    isTruthyFeature(nested.featured_snippet) ||
    isTruthyFeature(nested.featuredSnippet) ||
    isTruthyFeature(nested.answer_box) ||
    isTruthyFeature(nested.answerBox) ||
    organicList.some((item) => Boolean(item?.is_featured_snippet || item?.featured_snippet));

  return {
    position,
    url_found: urlFound,
    has_ai_overview: Boolean(hasAiOverview),
    has_featured_snippet: Boolean(hasFeaturedSnippet),
    organic_count: organicList.length,
  };
}

async function fetchJsonWithStatus(url, options = {}, fetchImpl = fetch, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      ...options,
      signal: options.signal || controller.signal,
    });

    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = { raw_body: text.slice(0, 500) };
      }
    }

    return { status: response.status, ok: response.ok, json };
  } finally {
    clearTimeout(timer);
  }
}

function assertProviderResponse(providerName, { status, ok, json }) {
  if (status === 429 || status === 403) {
    throw new QuotaExhaustedError(
      `Proveedor ${providerName} devolvió HTTP ${status} (cuota agotada o acceso limitado).`,
      { statusCode: status, providerName, details: json },
    );
  }

  // SerpStack can return HTTP 200 with { success: false, error: { code: 104 | 106, type: 'usage_limit_reached' } }
  if (providerName === 'serpstack' && json?.success === false && json?.error) {
    const errCode = Number(json.error.code);
    const errType = String(json.error.type || '');
    if (errCode === 104 || errCode === 106 || errType.includes('limit') || errType.includes('quota')) {
      throw new QuotaExhaustedError(
        `SerpStack indicó cuota agotada (${errType || errCode}): ${json.error.info || ''}`,
        { statusCode: 429, providerName, details: json.error },
      );
    }
    throw new ProviderRequestError(
      `Error de SerpStack (${errCode || errType}): ${json.error.info || 'Respuesta inválida'}`,
      { statusCode: status || 502, providerName, details: json.error },
    );
  }

  if (!ok) {
    throw new ProviderRequestError(
      `Proveedor ${providerName} devolvió HTTP ${status}.`,
      { statusCode: status, providerName, details: json },
    );
  }

  if (!json || typeof json !== 'object') {
    throw new ProviderRequestError(`Proveedor ${providerName} no devolvió JSON válido.`, {
      statusCode: 502,
      providerName,
    });
  }

  return json;
}

/**
 * 2. Adaptadores modulares para cada API SERP + Simulador JSON local.
 */
export const serpAdapters = {
  async cloro({ apiKey, term, location_name, country_code, language, device }, { fetchImpl = fetch } = {}) {
    const res = await fetchJsonWithStatus(
      'https://api.cloro.dev/v1/serp',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          query: term,
          location: location_name || undefined,
          country: (country_code || 'es').toUpperCase(),
          hl: language || 'es',
          device: device === 'mobile' ? 'mobile' : 'desktop',
          num: 100,
        }),
      },
      fetchImpl,
    );
    return assertProviderResponse('cloro', res);
  },

  async serpstack({ apiKey, term, location_name, country_code, language, device }, { fetchImpl = fetch } = {}) {
    const params = new URLSearchParams({
      access_key: apiKey,
      query: term,
      gl: (country_code || 'es').toLowerCase(),
      hl: (language || 'es').toLowerCase(),
      device: device === 'mobile' ? 'mobile' : 'desktop',
      num: '100',
      auto_location: '0',
    });
    if (location_name) {
      params.set('location', location_name);
    }

    const res = await fetchJsonWithStatus(
      `http://api.serpstack.com/search?${params.toString()}`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      fetchImpl,
    );
    return assertProviderResponse('serpstack', res);
  },

  async scraperapi({ apiKey, term, location_name, country_code, language, device }, { fetchImpl = fetch } = {}) {
    const params = new URLSearchParams({
      api_key: apiKey,
      query: term,
      country_code: (country_code || 'es').toLowerCase(),
      hl: (language || 'es').toLowerCase(),
      device_type: device === 'mobile' ? 'mobile' : 'desktop',
      num: '100',
      output_format: 'json',
    });
    if (location_name) {
      params.set('location', location_name);
    }

    const res = await fetchJsonWithStatus(
      `https://api.scraperapi.com/structured/google/search?${params.toString()}`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      fetchImpl,
    );
    return assertProviderResponse('scraperapi', res);
  },

  async scrapingdog({ apiKey, term, location_name, country_code, language, device }, { fetchImpl = fetch } = {}) {
    const params = new URLSearchParams({
      api_key: apiKey,
      query: term,
      country: (country_code || 'es').toLowerCase(),
      language: (language || 'es').toLowerCase(),
      results: '100',
      advance_search: 'true',
    });
    if (location_name) {
      params.set('location', location_name);
    }
    if (device === 'mobile') {
      params.set('mob_search', 'true');
    }

    const res = await fetchJsonWithStatus(
      `https://api.scrapingdog.com/google?${params.toString()}`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      fetchImpl,
    );
    return assertProviderResponse('scrapingdog', res);
  },

  /**
   * Simulador JSON / Prueba Local:
   * Genera una SERP JSON realista (o utiliza mockSerp personalizado) sin consumir créditos reales.
   */
  async simulator(
    { term, domain, target_url, location_name, country_code, language, device },
    { mockSerp = null } = {},
  ) {
    if (mockSerp && typeof mockSerp === 'object') {
      return mockSerp;
    }

    const cleanDomain = normalizeDomain(domain) || 'example.com';
    const slug = term
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');

    // Deterministic-ish hash mixed with minor jitter so repeated checks show realistic rank movement
    let hash = 0;
    const seedStr = `${cleanDomain}:${term}:${device}`;
    for (let i = 0; i < seedStr.length; i += 1) {
      hash = (hash * 31 + seedStr.charCodeAt(i)) >>> 0;
    }

    const jitter = Math.floor(Math.random() * 5) - 2; // -2 to +2
    const baseRank = (hash % 28) + 1;
    const isUnranked = hash % 11 === 0;
    const targetRank = isUnranked ? 0 : Math.max(1, Math.min(100, baseRank + jitter));

    const competitors = [
      'wikipedia.org',
      'forbes.es',
      'hubspot.es',
      'semrush.com',
      'ahrefs.com',
      'xataka.com',
      'shopify.com',
      'cyberclick.es',
      'iebschool.com',
      'moz.com',
    ];

    const organic_results = [];
    for (let pos = 1; pos <= 30; pos += 1) {
      if (pos === targetRank) {
        const pathPart = target_url
          ? target_url.startsWith('http')
            ? target_url
            : `https://${cleanDomain}${target_url.startsWith('/') ? '' : '/'}${target_url}`
          : `https://${cleanDomain}/${slug || 'guia-seo'}`;

        organic_results.push({
          position: pos,
          title: `${term} — ${cleanDomain}`,
          url: pathPart,
          snippet: `Resultado orgánico simulado para "${term}" en ${location_name || country_code}.`,
        });
      } else {
        const comp = competitors[(pos + hash) % competitors.length];
        organic_results.push({
          position: pos,
          title: `${term} | ${comp}`,
          url: `https://www.${comp}/${slug || 'articulo'}-${pos}`,
          snippet: `Competidor simulado #${pos} para ${term}.`,
        });
      }
    }

    return {
      search_metadata: {
        mode: 'simulator',
        query: term,
        location: location_name,
        country_code,
        language,
        device,
        simulated_at: new Date().toISOString(),
      },
      ai_overview: hash % 3 === 0 ? { text: `Resumen AI Overview simulado para "${term}".` } : null,
      featured_snippet:
        hash % 4 === 0
          ? { title: `Fragmento destacado: ${term}`, snippet: 'Respuesta destacada simulada.' }
          : null,
      organic_results,
    };
  },
};

/**
 * 3. Failover automático:
 * Selecciona la API activa con menor priority_order y cuota disponible (used_this_month < monthly_limit).
 * Ante HTTP 429 o 403, marca la API temporalmente al límite y salta inmediatamente a la siguiente.
 */
export async function fetchSerpWithFailover(
  searchParams,
  {
    database = db,
    simulate = false,
    mockSerp = null,
    fetchImpl = fetch,
    now = new Date(),
    onEvent = null,
  } = {},
) {
  const quotaResets = resetMonthlyQuotasIfDue(database, now);
  if (quotaResets.length > 0) {
    onEvent?.('quota_reset', { reset_count: quotaResets.length, providers: quotaResets });
  }

  if (simulate || mockSerp || process.env.SERP_SIMULATOR === 'true') {
    const raw = await serpAdapters.simulator(searchParams, { mockSerp });
    return {
      raw,
      providerUsed: {
        id: null,
        label: 'Simulador Local JSON',
        provider_name: 'simulator',
      },
      simulator: true,
      failovers: [],
      quotaResets,
    };
  }

  const candidates = database
    .prepare(`
      SELECT *
      FROM api_providers
      WHERE is_active = 1 AND used_this_month < monthly_limit
      ORDER BY priority_order ASC, id ASC
    `)
    .all();

  if (candidates.length === 0) {
    throw new Error(
      'No hay proveedores SERP activos con cuota disponible este mes. Añade una API key o activa el modo Simulador Local.',
    );
  }

  const failovers = [];
  const errors = [];

  for (const provider of candidates) {
    const adapter = serpAdapters[provider.provider_name];
    if (!adapter) {
      errors.push(`Adaptador no soportado: ${provider.provider_name}`);
      continue;
    }

    try {
      const raw = await adapter(
        {
          ...searchParams,
          apiKey: provider.api_key,
        },
        { fetchImpl },
      );

      database
        .prepare('UPDATE api_providers SET used_this_month = MIN(monthly_limit, used_this_month + 1) WHERE id = ?')
        .run(provider.id);

      const updatedProvider = database
        .prepare('SELECT id, label, provider_name, used_this_month, monthly_limit, priority_order FROM api_providers WHERE id = ?')
        .get(provider.id);

      return {
        raw,
        providerUsed: updatedProvider,
        simulator: false,
        failovers,
        quotaResets,
      };
    } catch (err) {
      if (err instanceof QuotaExhaustedError || err?.statusCode === 429 || err?.statusCode === 403) {
        // Marcar temporalmente al límite mensual y saltar a la siguiente API
        database
          .prepare('UPDATE api_providers SET used_this_month = monthly_limit WHERE id = ?')
          .run(provider.id);

        const failoverInfo = {
          provider_id: provider.id,
          provider_name: provider.provider_name,
          label: provider.label,
          status_code: err.statusCode || 429,
          reason: err.message,
        };
        failovers.push(failoverInfo);
        onEvent?.('failover', {
          keyword_id: searchParams.keyword_id,
          term: searchParams.term,
          ...failoverInfo,
        });
        continue;
      }

      const errorInfo = {
        provider_id: provider.id,
        provider_name: provider.provider_name,
        label: provider.label,
        status_code: err?.statusCode || null,
        reason: err?.message || 'Error desconocido al consultar proveedor SERP',
      };
      errors.push(`${provider.label} (${provider.provider_name}): ${errorInfo.reason}`);
      onEvent?.('failover', {
        keyword_id: searchParams.keyword_id,
        term: searchParams.term,
        ...errorInfo,
      });
    }
  }

  throw new Error(
    `Todos los proveedores SERP fallaron o agotaron su cuota. Detalles: ${
      [...failovers.map((f) => `${f.label} [HTTP ${f.status_code}]`), ...errors].join(' | ') ||
      'Sin proveedores disponibles'
    }`,
  );
}

/**
 * Comprueba una keyword individual, guarda el ranking en SQLite (source = 'serp')
 * y actualiza last_checked_at en keywords.
 */
export async function checkKeywordRank(
  keywordId,
  {
    database = db,
    simulate = false,
    mockSerp = null,
    fetchImpl = fetch,
    now = new Date(),
    onEvent = null,
  } = {},
) {
  const row = database
    .prepare(`
      SELECT
        k.*,
        p.name AS project_name,
        p.domain AS project_domain,
        p.country_code,
        p.language,
        p.location_name
      FROM keywords k
      INNER JOIN projects p ON p.id = k.project_id
      WHERE k.id = ?
    `)
    .get(keywordId);

  if (!row) {
    const err = new Error('Keyword no encontrada.');
    err.statusCode = 404;
    throw err;
  }

  const { raw, providerUsed, simulator, failovers, quotaResets } = await fetchSerpWithFailover(
    {
      keyword_id: row.id,
      term: row.term,
      domain: row.project_domain,
      target_url: row.target_url,
      location_name: row.location_name,
      country_code: row.country_code,
      language: row.language,
      device: row.device,
    },
    { database, simulate, mockSerp, fetchImpl, now, onEvent },
  );

  const parsed = parseSerpResults(raw, row.project_domain);
  const checkedAt = now.toISOString();

  const insertRanking = database.prepare(`
    INSERT INTO rankings (
      keyword_id, position, url_found, clicks, impressions,
      has_ai_overview, has_featured_snippet, source, checked_at
    )
    VALUES (?, ?, ?, 0, 0, ?, ?, 'serp', ?)
  `);
  const updateKeyword = database.prepare('UPDATE keywords SET last_checked_at = ? WHERE id = ?');

  let rankingId;
  const persistTx = database.transaction(() => {
    const info = insertRanking.run(
      row.id,
      parsed.position,
      parsed.url_found,
      parsed.has_ai_overview ? 1 : 0,
      parsed.has_featured_snippet ? 1 : 0,
      checkedAt,
    );
    rankingId = info.lastInsertRowid;
    updateKeyword.run(checkedAt, row.id);
  });

  persistTx();

  const saved = database.prepare('SELECT * FROM rankings WHERE id = ?').get(rankingId);

  return {
    keyword: {
      id: row.id,
      project_id: row.project_id,
      term: row.term,
      device: row.device,
      project_domain: row.project_domain,
      last_checked_at: checkedAt,
    },
    ranking: {
      ...saved,
      has_ai_overview: Boolean(saved.has_ai_overview),
      has_featured_snippet: Boolean(saved.has_featured_snippet),
    },
    provider_used: providerUsed,
    simulator,
    failovers,
    quota_resets: quotaResets,
  };
}

/**
 * Determina si una keyword está pendiente de revisión según su check_frequency:
 * - 'manual': nunca se incluye en check-due
 * - 'daily': > 24h desde last_checked_at (o nunca comprobada)
 * - 'weekly': > 7 días desde last_checked_at (o nunca comprobada)
 */
export function isKeywordDue(keyword, now = new Date()) {
  if (!keyword || keyword.check_frequency === 'manual') {
    return false;
  }

  if (!keyword.last_checked_at) {
    return true;
  }

  const lastChecked = new Date(keyword.last_checked_at);
  if (Number.isNaN(lastChecked.getTime())) {
    return true;
  }

  const elapsedMs = now.getTime() - lastChecked.getTime();
  if (keyword.check_frequency === 'daily') {
    return elapsedMs > ONE_DAY_MS;
  }
  if (keyword.check_frequency === 'weekly') {
    return elapsedMs > SEVEN_DAYS_MS;
  }

  return false;
}

export function getProjectKeywordsForCheck(projectId, { onlyDue = false, database = db, now = new Date() } = {}) {
  const project = database.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    const err = new Error('Proyecto no encontrado.');
    err.statusCode = 404;
    throw err;
  }

  const allKeywords = database
    .prepare(`
      SELECT *
      FROM keywords
      WHERE project_id = ?
      ORDER BY
        CASE priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC,
        id ASC
    `)
    .all(projectId);

  const keywords = onlyDue ? allKeywords.filter((kw) => isKeywordDue(kw, now)) : allKeywords;
  return {
    project,
    keywords,
    skipped_count: allKeywords.length - keywords.length,
  };
}

function sleep(ms, signal) {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/**
 * Ejecuta una cola de comprobaciones para un proyecto con pausa de 1 segundo entre peticiones
 * y callbacks en tiempo real pensados para streaming SSE.
 */
export async function checkProjectKeywords(
  projectId,
  {
    onlyDue = false,
    delayMs = DEFAULT_BATCH_DELAY_MS,
    simulate = false,
    mockSerp = null,
    database = db,
    fetchImpl = fetch,
    now = new Date(),
    signal = null,
    onEvent = null,
  } = {},
) {
  const startedAt = Date.now();
  const quotaResets = resetMonthlyQuotasIfDue(database, now);
  const { project, keywords, skipped_count } = getProjectKeywordsForCheck(projectId, {
    onlyDue,
    database,
    now,
  });

  const total = keywords.length;
  onEvent?.('start', {
    project_id: project.id,
    project_name: project.name,
    domain: project.domain,
    mode: onlyDue ? 'due' : 'all',
    simulator: Boolean(simulate || mockSerp || process.env.SERP_SIMULATOR === 'true'),
    total,
    skipped: skipped_count,
    quota_resets: quotaResets,
    started_at: new Date(startedAt).toISOString(),
  });

  const results = [];
  let completed = 0;
  let failed = 0;

  for (let i = 0; i < total; i += 1) {
    if (signal?.aborted) {
      onEvent?.('cancelled', {
        current: i,
        total,
        completed,
        failed,
        message: 'Conexión cerrada por el cliente; cola detenida.',
      });
      break;
    }

    const kw = keywords[i];
    const current = i + 1;

    onEvent?.('progress', {
      current,
      total,
      percent: Math.round(((current - 1) / total) * 100),
      keyword_id: kw.id,
      term: kw.term,
      device: kw.device,
      status: 'checking',
    });

    try {
      const checkResult = await checkKeywordRank(kw.id, {
        database,
        simulate,
        mockSerp,
        fetchImpl,
        now: new Date(),
        onEvent,
      });
      completed += 1;
      results.push(checkResult);

      onEvent?.('result', {
        current,
        total,
        percent: Math.round((current / total) * 100),
        keyword_id: kw.id,
        term: kw.term,
        device: kw.device,
        ranking: checkResult.ranking,
        provider_used: checkResult.provider_used,
        simulator: checkResult.simulator,
      });
    } catch (err) {
      failed += 1;
      onEvent?.('error', {
        current,
        total,
        percent: Math.round((current / total) * 100),
        keyword_id: kw.id,
        term: kw.term,
        device: kw.device,
        message: err?.message || 'Error al comprobar keyword',
      });
    }

    if (i < total - 1 && delayMs > 0 && !signal?.aborted) {
      await sleep(delayMs, signal);
    }
  }

  const summary = {
    project_id: project.id,
    mode: onlyDue ? 'due' : 'all',
    total,
    completed,
    failed,
    skipped: skipped_count,
    duration_ms: Date.now() - startedAt,
    finished_at: new Date().toISOString(),
    results,
  };

  onEvent?.('complete', summary);
  return summary;
}
