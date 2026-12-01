import { google } from 'googleapis';
import db from '../db.js';

export const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
export const GSC_REDIRECT_URI =
  process.env.GSC_REDIRECT_URI || 'http://localhost:3001/api/gsc/callback';
export const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:5173';

function createHttpError(message, statusCode = 400) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export function getGscCredentialsRecord(database = db) {
  return (
    database
      .prepare('SELECT id, client_id, client_secret, refresh_token, updated_at FROM gsc_credentials ORDER BY id DESC LIMIT 1')
      .get() || null
  );
}

/**
 * Guarda o actualiza client_id y client_secret (y opcionalmente refresh_token) en SQLite.
 * Si ya existía un refresh_token y no se envía uno nuevo explícitamente, lo preserva.
 */
export function saveGscCredentials(
  { client_id, client_secret, refresh_token },
  database = db,
) {
  const cleanClientId = typeof client_id === 'string' ? client_id.trim() : '';
  const cleanClientSecret = typeof client_secret === 'string' ? client_secret.trim() : '';

  if (!cleanClientId || !cleanClientSecret) {
    throw createHttpError('client_id y client_secret son obligatorios.', 400);
  }

  const existing = getGscCredentialsRecord(database);
  const now = new Date().toISOString();

  const resolvedRefreshToken =
    refresh_token !== undefined
      ? typeof refresh_token === 'string' && refresh_token.trim()
        ? refresh_token.trim()
        : null
      : existing?.refresh_token || null;

  if (existing) {
    database
      .prepare(`
        UPDATE gsc_credentials
        SET client_id = ?, client_secret = ?, refresh_token = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(cleanClientId, cleanClientSecret, resolvedRefreshToken, now, existing.id);
  } else {
    database
      .prepare(`
        INSERT INTO gsc_credentials (client_id, client_secret, refresh_token, updated_at)
        VALUES (?, ?, ?, ?)
      `)
      .run(cleanClientId, cleanClientSecret, resolvedRefreshToken, now);
  }

  const saved = getGscCredentialsRecord(database);
  return {
    configured: true,
    connected: Boolean(saved?.refresh_token),
    credentials: {
      id: saved.id,
      client_id: saved.client_id,
      has_client_secret: Boolean(saved.client_secret),
      has_refresh_token: Boolean(saved.refresh_token),
      updated_at: saved.updated_at,
    },
  };
}

export function createOAuth2Client({
  database = db,
  redirectUri = GSC_REDIRECT_URI,
  requireRefreshToken = false,
} = {}) {
  const creds = getGscCredentialsRecord(database);
  if (!creds || !creds.client_id || !creds.client_secret) {
    throw createHttpError(
      'Faltan las credenciales OAuth2 de Google Search Console (client_id y client_secret).',
      400,
    );
  }

  if (requireRefreshToken && !creds.refresh_token) {
    throw createHttpError(
      'Google Search Console no está autorizado todavía. Completa primero el flujo OAuth2.',
      401,
    );
  }

  const oauth2Client = new google.auth.OAuth2(
    creds.client_id,
    creds.client_secret,
    redirectUri,
  );

  if (creds.refresh_token) {
    oauth2Client.setCredentials({ refresh_token: creds.refresh_token });
  }

  return oauth2Client;
}

/**
 * Genera la URL de autorización OAuth2 con scope webmasters.readonly y redirect URI oficial.
 */
export function generateGscAuthUrl({
  database = db,
  redirectUri = GSC_REDIRECT_URI,
  oauth2Client = null,
} = {}) {
  const client = oauth2Client || createOAuth2Client({ database, redirectUri });
  const authUrl = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: true,
    scope: [GSC_SCOPE],
  });

  return {
    auth_url: authUrl,
    redirect_uri: redirectUri,
    scope: GSC_SCOPE,
  };
}

/**
 * Intercambia el authorization code por tokens y almacena refresh_token en gsc_credentials.
 */
export async function exchangeGscCallbackCode(
  code,
  { database = db, redirectUri = GSC_REDIRECT_URI, oauth2Client = null } = {},
) {
  if (!code || typeof code !== 'string' || !code.trim()) {
    throw createHttpError('Falta el parámetro OAuth2 "code".', 400);
  }

  const creds = getGscCredentialsRecord(database);
  if (!creds) {
    throw createHttpError('No hay credenciales client_id/client_secret guardadas en SQLite.', 400);
  }

  const client = oauth2Client || createOAuth2Client({ database, redirectUri });
  const { tokens } = await client.getToken(code.trim());
  const refreshToken = tokens?.refresh_token || creds.refresh_token || null;

  if (!refreshToken) {
    throw createHttpError(
      'Google no devolvió refresh_token. Revoca el acceso previo en tu cuenta de Google y vuelve a autorizar con prompt=consent.',
      400,
    );
  }

  const now = new Date().toISOString();
  database
    .prepare('UPDATE gsc_credentials SET refresh_token = ?, updated_at = ? WHERE id = ?')
    .run(refreshToken, now, creds.id);

  return {
    connected: true,
    has_refresh_token: true,
    updated_at: now,
  };
}

function getSearchConsoleClient({ database = db, searchconsoleClient = null } = {}) {
  if (searchconsoleClient) return searchconsoleClient;
  const auth = createOAuth2Client({ database, requireRefreshToken: true });
  return google.searchconsole({ version: 'v1', auth });
}

/**
 * Devuelve la lista de propiedades verificadas en Google Search Console.
 */
export async function listVerifiedGscSites({
  database = db,
  searchconsoleClient = null,
} = {}) {
  const sc = getSearchConsoleClient({ database, searchconsoleClient });
  const response = await sc.sites.list();
  const entries = response?.data?.siteEntry || [];

  return entries
    .filter((entry) => entry?.siteUrl && entry.permissionLevel !== 'siteUnverifiedUser')
    .map((entry) => ({
      siteUrl: entry.siteUrl,
      permissionLevel: entry.permissionLevel || 'siteRestrictedUser',
      type: entry.siteUrl.startsWith('sc-domain:') ? 'domain' : 'url_prefix',
    }))
    .sort((a, b) => a.siteUrl.localeCompare(b.siteUrl));
}

function formatDateYYYYMMDD(date) {
  return date.toISOString().slice(0, 10);
}

export function mapGscDevice(gscDevice) {
  const upper = String(gscDevice || 'DESKTOP').toUpperCase();
  return upper === 'DESKTOP' ? 'desktop' : 'mobile';
}

/**
 * Agrupa filas de searchanalytics.query (dimensiones: ['query', 'page', 'device'])
 * por clave (query normalizada, device), calculando posición media ponderada por impresiones,
 * clics totales, impresiones totales y seleccionando la URL exacta principal.
 */
export function aggregateGscRows(rows = []) {
  const map = new Map();

  for (const row of rows) {
    const keys = Array.isArray(row?.keys) ? row.keys : [];
    const rawQuery = typeof keys[0] === 'string' ? keys[0].trim() : '';
    const rawPage = typeof keys[1] === 'string' ? keys[1].trim() : null;
    const mappedDevice = mapGscDevice(keys[2]);

    if (!rawQuery) continue;

    const normalizedQuery = rawQuery.toLowerCase();
    const compositeKey = `${normalizedQuery}::${mappedDevice}`;
    const clicks = Number(row.clicks) || 0;
    const impressions = Number(row.impressions) || 0;
    const position = Number(row.position) || 0;

    let entry = map.get(compositeKey);
    if (!entry) {
      entry = {
        term: rawQuery,
        normalized_query: normalizedQuery,
        device: mappedDevice,
        clicks: 0,
        impressions: 0,
        weighted_pos_sum: 0,
        raw_pos_sum: 0,
        row_count: 0,
        best_url: rawPage,
        best_url_impressions: -1,
        best_url_clicks: -1,
      };
      map.set(compositeKey, entry);
    }

    entry.clicks += clicks;
    entry.impressions += impressions;
    entry.weighted_pos_sum += position * impressions;
    entry.raw_pos_sum += position;
    entry.row_count += 1;

    if (
      rawPage &&
      (impressions > entry.best_url_impressions ||
        (impressions === entry.best_url_impressions && clicks > entry.best_url_clicks))
    ) {
      entry.best_url = rawPage;
      entry.best_url_impressions = impressions;
      entry.best_url_clicks = clicks;
    }
  }

  const aggregated = [];
  for (const item of map.values()) {
    const avgPos =
      item.impressions > 0
        ? item.weighted_pos_sum / item.impressions
        : item.row_count > 0
          ? item.raw_pos_sum / item.row_count
          : 0;
    const roundedPosition = avgPos > 0 ? Math.max(1, Math.round(avgPos)) : 0;

    aggregated.push({
      term: item.term,
      normalized_query: item.normalized_query,
      device: item.device,
      position: roundedPosition,
      url_found: item.best_url || null,
      clicks: Math.round(item.clicks),
      impressions: Math.round(item.impressions),
    });
  }

  return aggregated;
}

/**
 * Sincroniza los rankings de los últimos 7 días desde Google Search Console para un proyecto.
 * - Agrupa por ['query', 'page', 'device'] sin gastar créditos de APIs SERP externas.
 * - Cruza con keywords existentes y guarda en rankings con source = 'gsc'.
 * - Si discoverNew === true, importa automáticamente las top 30 consultas con más impresiones
 *   que aún no estén registradas en el proyecto.
 */
export async function syncProjectWithGsc(
  projectId,
  {
    discoverNew = false,
    days = 7,
    database = db,
    searchconsoleClient = null,
    now = new Date(),
  } = {},
) {
  const project = database.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    throw createHttpError('Proyecto no encontrado.', 404);
  }

  if (!project.gsc_site_url || !project.gsc_site_url.trim()) {
    throw createHttpError(
      'Este proyecto no tiene ninguna propiedad de Google Search Console vinculada (gsc_site_url).',
      400,
    );
  }

  const sc = getSearchConsoleClient({ database, searchconsoleClient });

  const endDateObj = new Date(now.getTime());
  const startDateObj = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  const startDate = formatDateYYYYMMDD(startDateObj);
  const endDate = formatDateYYYYMMDD(endDateObj);

  const apiResponse = await sc.searchanalytics.query({
    siteUrl: project.gsc_site_url.trim(),
    requestBody: {
      startDate,
      endDate,
      dimensions: ['query', 'page', 'device'],
      rowLimit: 25000,
    },
  });

  const rawRows = apiResponse?.data?.rows || [];
  const aggregated = aggregateGscRows(rawRows);

  const existingKeywords = database
    .prepare('SELECT id, term, device FROM keywords WHERE project_id = ?')
    .all(projectId);

  const existingMap = new Map();
  for (const kw of existingKeywords) {
    const key = `${kw.term.trim().toLowerCase()}::${kw.device}`;
    existingMap.set(key, kw);
  }

  const matchedEntries = [];
  const unmatchedEntries = [];

  for (const entry of aggregated) {
    const key = `${entry.normalized_query}::${entry.device}`;
    const matchedKw = existingMap.get(key);
    if (matchedKw) {
      matchedEntries.push({ keyword: matchedKw, entry });
    } else {
      unmatchedEntries.push(entry);
    }
  }

  const toDiscover = discoverNew
    ? [...unmatchedEntries]
        .sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks)
        .slice(0, 30)
    : [];

  const syncedAt = now.toISOString();

  const insertKeywordStmt = database.prepare(`
    INSERT INTO keywords (
      project_id, term, device, target_url, tags, priority, check_frequency, last_checked_at
    )
    VALUES (?, ?, ?, ?, 'gsc-discovered', 'medium', 'weekly', ?)
  `);
  const insertRankingStmt = database.prepare(`
    INSERT INTO rankings (
      keyword_id, position, url_found, clicks, impressions,
      has_ai_overview, has_featured_snippet, source, checked_at
    )
    VALUES (?, ?, ?, ?, ?, 0, 0, 'gsc', ?)
  `);
  const updateKeywordCheckedStmt = database.prepare(
    'UPDATE keywords SET last_checked_at = ? WHERE id = ?',
  );

  const matchedSummary = [];
  const discoveredSummary = [];

  const tx = database.transaction(() => {
    for (const { keyword, entry } of matchedEntries) {
      insertRankingStmt.run(
        keyword.id,
        entry.position,
        entry.url_found,
        entry.clicks,
        entry.impressions,
        syncedAt,
      );
      updateKeywordCheckedStmt.run(syncedAt, keyword.id);
      matchedSummary.push({
        keyword_id: keyword.id,
        term: keyword.term,
        device: keyword.device,
        position: entry.position,
        url_found: entry.url_found,
        clicks: entry.clicks,
        impressions: entry.impressions,
      });
    }

    for (const entry of toDiscover) {
      const info = insertKeywordStmt.run(
        projectId,
        entry.term,
        entry.device,
        entry.url_found,
        syncedAt,
      );
      const newKeywordId = Number(info.lastInsertRowid);
      insertRankingStmt.run(
        newKeywordId,
        entry.position,
        entry.url_found,
        entry.clicks,
        entry.impressions,
        syncedAt,
      );
      discoveredSummary.push({
        keyword_id: newKeywordId,
        term: entry.term,
        device: entry.device,
        position: entry.position,
        url_found: entry.url_found,
        clicks: entry.clicks,
        impressions: entry.impressions,
      });
    }
  });

  tx();

  return {
    project_id: project.id,
    project_name: project.name,
    gsc_site_url: project.gsc_site_url,
    date_range: { startDate, endDate },
    rows_fetched: rawRows.length,
    unique_query_device_pairs: aggregated.length,
    matched_keywords: matchedSummary.length,
    discovered_keywords: discoveredSummary.length,
    rankings_saved: matchedSummary.length + discoveredSummary.length,
    synced_at: syncedAt,
    matched: matchedSummary,
    discovered: discoveredSummary,
  };
}
