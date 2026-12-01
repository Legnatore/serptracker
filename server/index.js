import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import db, { DB_PATH } from './db.js';
import {
  FRONTEND_URL,
  exchangeGscCallbackCode,
  generateGscAuthUrl,
  listVerifiedGscSites,
  saveGscCredentials,
  syncProjectWithGsc,
} from './services/gscSync.js';
import {
  checkKeywordRank,
  checkProjectKeywords,
  isKeywordDue,
  resetMonthlyQuotasIfDue,
} from './services/rankChecker.js';

const app = express();
const PORT = Number(process.env.PORT) || 3001;

const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim());

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        callback(null, true);
        return;
      }
      callback(null, true);
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: '10mb' }));

// Helper to normalize SQLite boolean fields for JSON responses
function serializeProvider(row, maskKey = true) {
  if (!row) return null;
  const rawKey = row.api_key || '';
  const maskedKey =
    rawKey.length <= 8
      ? '••••••••'
      : `${rawKey.slice(0, 4)}••••${rawKey.slice(-4)}`;
  return {
    ...row,
    api_key_masked: maskedKey,
    api_key: maskKey ? undefined : rawKey,
    is_active: Boolean(row.is_active),
  };
}

function serializeRanking(row) {
  if (!row) return null;
  return {
    ...row,
    has_ai_overview: Boolean(row.has_ai_overview),
    has_featured_snippet: Boolean(row.has_featured_snippet),
  };
}

// ---------- Health & System Info ----------
app.get('/api/health', (_req, res) => {
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((t) => t.name);

  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }

  res.json({
    status: 'ok',
    service: 'SERPTracker Pro API',
    port: PORT,
    database: {
      engine: 'sqlite (better-sqlite3)',
      tables,
      size_bytes: dbSizeBytes,
    },
    timestamp: new Date().toISOString(),
  });
});

// ---------- Dashboard Summary ----------
app.get('/api/dashboard', (_req, res) => {
  const projectCount = db.prepare('SELECT COUNT(*) AS count FROM projects').get().count;
  const keywordCount = db.prepare('SELECT COUNT(*) AS count FROM keywords').get().count;

  const latestRankings = db
    .prepare(`
      SELECT r.*, k.term, k.device, k.project_id, k.priority, p.name AS project_name, p.domain AS project_domain
      FROM rankings r
      INNER JOIN (
        SELECT keyword_id, MAX(id) AS max_id
        FROM rankings
        GROUP BY keyword_id
      ) latest ON r.id = latest.max_id
      INNER JOIN keywords k ON k.id = r.keyword_id
      INNER JOIN projects p ON p.id = k.project_id
      ORDER BY r.checked_at DESC
    `)
    .all()
    .map(serializeRanking);

  const ranked = latestRankings.filter((r) => r.position > 0);
  const top3 = ranked.filter((r) => r.position <= 3).length;
  const top10 = ranked.filter((r) => r.position <= 10).length;
  const top30 = ranked.filter((r) => r.position <= 30).length;
  const top100 = ranked.length;
  const unranked = latestRankings.filter((r) => r.position === 0).length;
  const avgPosition =
    ranked.length > 0
      ? Number((ranked.reduce((acc, item) => acc + item.position, 0) / ranked.length).toFixed(1))
      : 0;
  const aiOverviewCount = latestRankings.filter((r) => r.has_ai_overview).length;
  const featuredSnippetCount = latestRankings.filter((r) => r.has_featured_snippet).length;
  const totalClicks = latestRankings.reduce((acc, item) => acc + (item.clicks || 0), 0);
  const totalImpressions = latestRankings.reduce((acc, item) => acc + (item.impressions || 0), 0);

  const providers = db
    .prepare('SELECT * FROM api_providers ORDER BY is_active DESC, priority_order ASC, id ASC')
    .all();

  const quotaTotal = providers
    .filter((p) => p.is_active)
    .reduce((acc, p) => acc + p.monthly_limit, 0);
  const quotaUsed = providers
    .filter((p) => p.is_active)
    .reduce((acc, p) => acc + p.used_this_month, 0);

  const gscCred = db
    .prepare('SELECT id, client_id, refresh_token, updated_at FROM gsc_credentials ORDER BY id DESC LIMIT 1')
    .get();

  const trendRows = db
    .prepare(`
      SELECT
        substr(checked_at, 1, 10) AS date,
        ROUND(AVG(CASE WHEN position > 0 THEN position END), 1) AS avg_position,
        SUM(CASE WHEN position BETWEEN 1 AND 3 THEN 1 ELSE 0 END) AS top3,
        SUM(CASE WHEN position BETWEEN 1 AND 10 THEN 1 ELSE 0 END) AS top10,
        SUM(clicks) AS clicks
      FROM rankings
      GROUP BY substr(checked_at, 1, 10)
      ORDER BY date ASC
      LIMIT 30
    `)
    .all();

  const distribution = [
    { bucket: 'Top 1-3', count: top3 },
    { bucket: 'Top 4-10', count: Math.max(0, top10 - top3) },
    { bucket: 'Top 11-30', count: Math.max(0, top30 - top10) },
    { bucket: 'Top 31-100', count: Math.max(0, top100 - top30) },
    { bucket: '> 100', count: unranked },
  ];

  res.json({
    kpis: {
      projects: projectCount,
      keywords: keywordCount,
      avg_position: avgPosition,
      top3,
      top10,
      top30,
      ai_overview_count: aiOverviewCount,
      featured_snippet_count: featuredSnippetCount,
      total_clicks: totalClicks,
      total_impressions: totalImpressions,
      quota_total: quotaTotal,
      quota_used: quotaUsed,
      quota_remaining: Math.max(0, quotaTotal - quotaUsed),
      active_providers: providers.filter((p) => p.is_active).length,
      gsc_connected: Boolean(gscCred && gscCred.refresh_token),
    },
    trend: trendRows,
    distribution,
    recent_rankings: latestRankings.slice(0, 12),
  });
});

// ---------- Projects CRUD ----------
app.get('/api/projects', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        p.*,
        COUNT(DISTINCT k.id) AS keyword_count,
        ROUND(AVG(CASE WHEN latest_r.position > 0 THEN latest_r.position END), 1) AS avg_position,
        SUM(CASE WHEN latest_r.position BETWEEN 1 AND 10 THEN 1 ELSE 0 END) AS top10_count
      FROM projects p
      LEFT JOIN keywords k ON k.project_id = p.id
      LEFT JOIN (
        SELECT r.keyword_id, r.position
        FROM rankings r
        INNER JOIN (
          SELECT keyword_id, MAX(id) AS max_id
          FROM rankings
          GROUP BY keyword_id
        ) m ON r.id = m.max_id
      ) latest_r ON latest_r.keyword_id = k.id
      GROUP BY p.id
      ORDER BY p.created_at DESC, p.id DESC
    `)
    .all();

  res.json(rows);
});

app.post('/api/projects', (req, res) => {
  const {
    name,
    domain,
    country_code = 'es',
    language = 'es',
    location_name = 'Madrid, Spain',
    gsc_site_url = null,
  } = req.body || {};

  if (!name?.trim() || !domain?.trim()) {
    return res.status(400).json({ error: 'Los campos name y domain son obligatorios.' });
  }

  const normalizedDomain = domain
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');

  const stmt = db.prepare(`
    INSERT INTO projects (name, domain, country_code, language, location_name, gsc_site_url)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  const info = stmt.run(
    name.trim(),
    normalizedDomain,
    country_code.trim().toLowerCase(),
    language.trim().toLowerCase(),
    location_name.trim(),
    gsc_site_url?.trim() || null,
  );

  const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid);
  res.status(201).json(created);
});

app.put('/api/projects/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const {
    name = existing.name,
    domain = existing.domain,
    country_code = existing.country_code,
    language = existing.language,
    location_name = existing.location_name,
    gsc_site_url = existing.gsc_site_url,
  } = req.body || {};

  db.prepare(`
    UPDATE projects
    SET name = ?, domain = ?, country_code = ?, language = ?, location_name = ?, gsc_site_url = ?
    WHERE id = ?
  `).run(
    name.trim(),
    domain.trim().replace(/^https?:\/\//i, '').replace(/\/+$/, ''),
    country_code.trim().toLowerCase(),
    language.trim().toLowerCase(),
    location_name.trim(),
    gsc_site_url ? gsc_site_url.trim() : null,
    id,
  );

  const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
  res.json(updated);
});

app.delete('/api/projects/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }
  res.status(204).send();
});

// ---------- Keywords CRUD ----------
function computePositionChange(currentPos, previousPos) {
  if (
    currentPos === null ||
    currentPos === undefined ||
    previousPos === null ||
    previousPos === undefined
  ) {
    return null;
  }
  const curr = Number(currentPos);
  const prev = Number(previousPos);
  if (curr === prev) return 0;
  // Entering top 100 from unranked (0)
  if (prev === 0 && curr > 0) return 101 - curr;
  // Dropping out of top 100 to unranked (0)
  if (prev > 0 && curr === 0) return -(101 - prev);
  // Lower numeric rank = better position (e.g. 10 -> 4 => +6)
  return prev - curr;
}

function getEnrichedProjectKeywords(projectId, now = new Date()) {
  return db
    .prepare(`
      WITH ranked_history AS (
        SELECT
          r.*,
          ROW_NUMBER() OVER (PARTITION BY r.keyword_id ORDER BY r.checked_at DESC, r.id DESC) AS rn
        FROM rankings r
        INNER JOIN keywords k_sub ON k_sub.id = r.keyword_id
        WHERE k_sub.project_id = ?
      ),
      best_stats AS (
        SELECT
          r.keyword_id,
          MIN(CASE WHEN r.position > 0 THEN r.position END) AS best_position,
          COUNT(*) AS rankings_count
        FROM rankings r
        INNER JOIN keywords k_sub ON k_sub.id = r.keyword_id
        WHERE k_sub.project_id = ?
        GROUP BY r.keyword_id
      )
      SELECT
        k.*,
        curr.position AS latest_position,
        curr.url_found AS latest_url_found,
        curr.clicks AS latest_clicks,
        curr.impressions AS latest_impressions,
        curr.has_ai_overview AS latest_has_ai_overview,
        curr.has_featured_snippet AS latest_has_featured_snippet,
        curr.source AS latest_source,
        curr.checked_at AS latest_checked_at,
        prev.position AS previous_position,
        prev.checked_at AS previous_checked_at,
        best.best_position AS best_position,
        COALESCE(best.rankings_count, 0) AS rankings_count
      FROM keywords k
      LEFT JOIN ranked_history curr ON curr.keyword_id = k.id AND curr.rn = 1
      LEFT JOIN ranked_history prev ON prev.keyword_id = k.id AND prev.rn = 2
      LEFT JOIN best_stats best ON best.keyword_id = k.id
      WHERE k.project_id = ?
      ORDER BY
        CASE k.priority WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END ASC,
        k.created_at DESC,
        k.id DESC
    `)
    .all(projectId, projectId, projectId)
    .map((row) => ({
      ...row,
      latest_has_ai_overview: Boolean(row.latest_has_ai_overview),
      latest_has_featured_snippet: Boolean(row.latest_has_featured_snippet),
      position_change: computePositionChange(row.latest_position, row.previous_position),
      is_due: isKeywordDue(row, now),
    }));
}

app.get('/api/projects/:projectId/keywords', (req, res) => {
  const projectId = Number(req.params.projectId);
  res.json(getEnrichedProjectKeywords(projectId));
});

app.post('/api/projects/:projectId/keywords', (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const {
    term,
    device = 'desktop',
    target_url = null,
    tags = '',
    priority = 'medium',
    check_frequency = 'weekly',
  } = req.body || {};

  if (!term?.trim()) {
    return res.status(400).json({ error: 'El campo term es obligatorio.' });
  }

  try {
    const info = db
      .prepare(`
        INSERT INTO keywords (project_id, term, device, target_url, tags, priority, check_frequency)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        projectId,
        term.trim(),
        device,
        target_url?.trim() || null,
        tags.trim(),
        priority,
        check_frequency,
      );

    const created = db.prepare('SELECT * FROM keywords WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.post('/api/projects/:projectId/keywords/bulk', (req, res) => {
  const projectId = Number(req.params.projectId);
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const {
    terms,
    device = 'desktop',
    tags = '',
    priority = 'medium',
    check_frequency = 'weekly',
  } = req.body || {};

  const rawList = Array.isArray(terms)
    ? terms
    : typeof terms === 'string'
      ? terms.split(/\r?\n/)
      : [];

  const uniqueTerms = [];
  const seen = new Set();
  for (const item of rawList) {
    const clean = String(item || '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueTerms.push(clean);
  }

  if (uniqueTerms.length === 0) {
    return res.status(400).json({ error: 'Introduce al menos una keyword válida.' });
  }

  const existing = db
    .prepare('SELECT LOWER(TRIM(term)) AS norm_term FROM keywords WHERE project_id = ? AND device = ?')
    .all(projectId, device);
  const existingSet = new Set(existing.map((r) => r.norm_term));

  const insertStmt = db.prepare(`
    INSERT INTO keywords (project_id, term, device, target_url, tags, priority, check_frequency)
    VALUES (?, ?, ?, NULL, ?, ?, ?)
  `);

  const inserted = [];
  let skipped = 0;

  try {
    const tx = db.transaction(() => {
      for (const term of uniqueTerms) {
        if (existingSet.has(term.toLowerCase())) {
          skipped += 1;
          continue;
        }
        const info = insertStmt.run(
          projectId,
          term,
          device,
          String(tags || '').trim(),
          priority,
          check_frequency,
        );
        inserted.push(Number(info.lastInsertRowid));
      }
    });
    tx();

    res.status(201).json({
      inserted_count: inserted.length,
      skipped_duplicates: skipped,
      ids: inserted,
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/keywords/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM keywords WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Keyword no encontrada.' });
  }

  const {
    term = existing.term,
    device = existing.device,
    target_url = existing.target_url,
    tags = existing.tags,
    priority = existing.priority,
    check_frequency = existing.check_frequency,
  } = req.body || {};

  try {
    db.prepare(`
      UPDATE keywords
      SET term = ?, device = ?, target_url = ?, tags = ?, priority = ?, check_frequency = ?
      WHERE id = ?
    `).run(
      String(term).trim(),
      device,
      target_url ? String(target_url).trim() : null,
      String(tags ?? '').trim(),
      priority,
      check_frequency,
      id,
    );

    const updated = db.prepare('SELECT * FROM keywords WHERE id = ?').get(id);
    res.json({
      ...updated,
      is_due: isKeywordDue(updated),
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/keywords/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM keywords WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Keyword no encontrada.' });
  }
  res.status(204).send();
});

// ---------- Rankings ----------
app.get('/api/keywords/:keywordId/rankings', (req, res) => {
  const keywordId = Number(req.params.keywordId);
  const rows = db
    .prepare('SELECT * FROM rankings WHERE keyword_id = ? ORDER BY checked_at DESC, id DESC LIMIT 100')
    .all(keywordId)
    .map(serializeRanking);
  res.json(rows);
});

app.post('/api/keywords/:keywordId/rankings', (req, res) => {
  const keywordId = Number(req.params.keywordId);
  const keyword = db.prepare('SELECT id FROM keywords WHERE id = ?').get(keywordId);
  if (!keyword) {
    return res.status(404).json({ error: 'Keyword no encontrada.' });
  }

  const {
    position = 0,
    url_found = null,
    clicks = 0,
    impressions = 0,
    has_ai_overview = false,
    has_featured_snippet = false,
    source = 'serp',
  } = req.body || {};

  try {
    const now = new Date().toISOString();
    const info = db
      .prepare(`
        INSERT INTO rankings (
          keyword_id, position, url_found, clicks, impressions,
          has_ai_overview, has_featured_snippet, source, checked_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        keywordId,
        Number(position) || 0,
        url_found,
        Number(clicks) || 0,
        Number(impressions) || 0,
        has_ai_overview ? 1 : 0,
        has_featured_snippet ? 1 : 0,
        source,
        now,
      );

    db.prepare('UPDATE keywords SET last_checked_at = ? WHERE id = ?').run(now, keywordId);

    const created = db.prepare('SELECT * FROM rankings WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(serializeRanking(created));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- SERP Rank Checker (SSE Real-Time Progress) ----------
function setupSse(res) {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const sendEvent = (eventName, data) => {
    if (res.writableEnded || abortController.signal.aborted) return;
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  return { sendEvent, signal: abortController.signal };
}

function parseCheckOptions(req) {
  const body = req.body || {};
  const querySimulate = req.query.simulate === 'true' || req.query.simulate === '1';
  const simulate = Boolean(body.simulate || body.mode === 'simulator' || querySimulate);
  const mockSerp = body.mockSerp && typeof body.mockSerp === 'object' ? body.mockSerp : null;
  return { simulate, mockSerp };
}

app.post('/api/keywords/:id/check', async (req, res) => {
  const keywordId = Number(req.params.id);
  const keyword = db
    .prepare(`
      SELECT k.id, k.project_id, k.term, k.device, p.domain AS project_domain
      FROM keywords k
      INNER JOIN projects p ON p.id = k.project_id
      WHERE k.id = ?
    `)
    .get(keywordId);

  if (!keyword) {
    return res.status(404).json({ error: 'Keyword no encontrada.' });
  }

  const { simulate, mockSerp } = parseCheckOptions(req);
  const { sendEvent } = setupSse(res);
  const startedAt = Date.now();

  sendEvent('start', {
    mode: 'single',
    keyword_id: keyword.id,
    project_id: keyword.project_id,
    term: keyword.term,
    device: keyword.device,
    simulator: Boolean(simulate || mockSerp || process.env.SERP_SIMULATOR === 'true'),
    total: 1,
    started_at: new Date(startedAt).toISOString(),
  });

  sendEvent('progress', {
    current: 1,
    total: 1,
    percent: 0,
    keyword_id: keyword.id,
    term: keyword.term,
    device: keyword.device,
    status: 'checking',
  });

  try {
    const result = await checkKeywordRank(keywordId, {
      simulate,
      mockSerp,
      onEvent: (eventName, payload) => sendEvent(eventName, payload),
    });

    sendEvent('result', {
      current: 1,
      total: 1,
      percent: 100,
      keyword_id: keyword.id,
      term: keyword.term,
      device: keyword.device,
      ranking: result.ranking,
      provider_used: result.provider_used,
      simulator: result.simulator,
    });

    sendEvent('complete', {
      mode: 'single',
      total: 1,
      completed: 1,
      failed: 0,
      duration_ms: Date.now() - startedAt,
      finished_at: new Date().toISOString(),
      results: [result],
    });
  } catch (err) {
    sendEvent('error', {
      current: 1,
      total: 1,
      percent: 100,
      keyword_id: keyword.id,
      term: keyword.term,
      device: keyword.device,
      message: err?.message || 'Error al comprobar la keyword.',
    });
    sendEvent('complete', {
      mode: 'single',
      total: 1,
      completed: 0,
      failed: 1,
      duration_ms: Date.now() - startedAt,
      finished_at: new Date().toISOString(),
      results: [],
    });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/projects/:id/check-all', async (req, res) => {
  const projectId = Number(req.params.id);
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const { simulate, mockSerp } = parseCheckOptions(req);
  const { sendEvent, signal } = setupSse(res);

  try {
    await checkProjectKeywords(projectId, {
      onlyDue: false,
      delayMs: 1000,
      simulate,
      mockSerp,
      signal,
      onEvent: (eventName, payload) => sendEvent(eventName, payload),
    });
  } catch (err) {
    sendEvent('error', { message: err?.message || 'Error ejecutando check-all.' });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

app.post('/api/projects/:id/check-due', async (req, res) => {
  const projectId = Number(req.params.id);
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const { simulate, mockSerp } = parseCheckOptions(req);
  const { sendEvent, signal } = setupSse(res);

  try {
    await checkProjectKeywords(projectId, {
      onlyDue: true,
      delayMs: 1000,
      simulate,
      mockSerp,
      signal,
      onEvent: (eventName, payload) => sendEvent(eventName, payload),
    });
  } catch (err) {
    sendEvent('error', { message: err?.message || 'Error ejecutando check-due.' });
  } finally {
    if (!res.writableEnded) {
      res.end();
    }
  }
});

// ---------- API Providers CRUD ----------
app.get('/api/providers', (_req, res) => {
  resetMonthlyQuotasIfDue();
  const rows = db
    .prepare('SELECT * FROM api_providers ORDER BY priority_order ASC, id ASC')
    .all()
    .map((row) => serializeProvider(row, true));
  res.json(rows);
});

app.post('/api/providers', (req, res) => {
  const {
    label,
    provider_name,
    api_key,
    monthly_limit = 100,
    used_this_month = 0,
    reset_day = 1,
    priority_order = 1,
    is_active = true,
    last_reset_at = new Date().toISOString(),
  } = req.body || {};

  if (!label?.trim() || !provider_name || !api_key?.trim()) {
    return res.status(400).json({ error: 'label, provider_name y api_key son obligatorios.' });
  }

  try {
    const info = db
      .prepare(`
        INSERT INTO api_providers (
          label, provider_name, api_key, monthly_limit,
          used_this_month, reset_day, priority_order, is_active, last_reset_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        label.trim(),
        provider_name,
        api_key.trim(),
        Number(monthly_limit),
        Number(used_this_month),
        Number(reset_day),
        Number(priority_order),
        is_active ? 1 : 0,
        last_reset_at,
      );

    const created = db.prepare('SELECT * FROM api_providers WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(serializeProvider(created, true));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.patch('/api/providers/:id', (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM api_providers WHERE id = ?').get(id);
  if (!existing) {
    return res.status(404).json({ error: 'Proveedor no encontrado.' });
  }

  const {
    label = existing.label,
    provider_name = existing.provider_name,
    api_key,
    monthly_limit = existing.monthly_limit,
    used_this_month = existing.used_this_month,
    reset_day = existing.reset_day,
    priority_order = existing.priority_order,
    is_active = Boolean(existing.is_active),
  } = req.body || {};

  const resolvedApiKey =
    typeof api_key === 'string' && api_key.trim().length > 0 ? api_key.trim() : existing.api_key;

  try {
    db.prepare(`
      UPDATE api_providers
      SET label = ?, provider_name = ?, api_key = ?, monthly_limit = ?,
          used_this_month = ?, reset_day = ?, priority_order = ?, is_active = ?
      WHERE id = ?
    `).run(
      label.trim(),
      provider_name,
      resolvedApiKey,
      Number(monthly_limit),
      Number(used_this_month),
      Number(reset_day),
      Number(priority_order),
      is_active ? 1 : 0,
      id,
    );

    const updated = db.prepare('SELECT * FROM api_providers WHERE id = ?').get(id);
    res.json(serializeProvider(updated, true));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.delete('/api/providers/:id', (req, res) => {
  const id = Number(req.params.id);
  const result = db.prepare('DELETE FROM api_providers WHERE id = ?').run(id);
  if (result.changes === 0) {
    return res.status(404).json({ error: 'Proveedor no encontrado.' });
  }
  res.status(204).send();
});

// ---------- Google Search Console (OAuth2 + Sync) ----------
app.get('/api/gsc/credentials', (_req, res) => {
  const row = db
    .prepare('SELECT id, client_id, client_secret, refresh_token, updated_at FROM gsc_credentials ORDER BY id DESC LIMIT 1')
    .get();

  if (!row) {
    return res.json({ configured: false, connected: false, credentials: null });
  }

  res.json({
    configured: true,
    connected: Boolean(row.refresh_token),
    credentials: {
      id: row.id,
      client_id: row.client_id,
      has_client_secret: Boolean(row.client_secret),
      has_refresh_token: Boolean(row.refresh_token),
      updated_at: row.updated_at,
    },
  });
});

function handleSaveGscCredentials(req, res) {
  try {
    const result = saveGscCredentials(req.body || {});
    res.json(result);
  } catch (err) {
    res.status(err?.statusCode || 400).json({ error: err?.message || 'Error guardando credenciales GSC.' });
  }
}

app.post('/api/gsc/credentials', handleSaveGscCredentials);
app.put('/api/gsc/credentials', handleSaveGscCredentials);

app.get('/api/gsc/auth-url', (_req, res) => {
  try {
    const payload = generateGscAuthUrl();
    res.json(payload);
  } catch (err) {
    res.status(err?.statusCode || 400).json({ error: err?.message || 'No se pudo generar la URL OAuth2.' });
  }
});

app.get('/api/gsc/callback', async (req, res) => {
  const oauthError = req.query.error;
  if (oauthError) {
    const msg = encodeURIComponent(`Autorización de Google cancelada o rechazada (${String(oauthError)}).`);
    return res.redirect(`${FRONTEND_URL}/?gsc=error&message=${msg}`);
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!code) {
    const msg = encodeURIComponent('No se recibió el código OAuth2 desde Google.');
    return res.redirect(`${FRONTEND_URL}/?gsc=error&message=${msg}`);
  }

  try {
    await exchangeGscCallbackCode(code);
    const msg = encodeURIComponent('Google Search Console conectado correctamente.');
    return res.redirect(`${FRONTEND_URL}/?gsc=connected&message=${msg}`);
  } catch (err) {
    const msg = encodeURIComponent(err?.message || 'Error al intercambiar el código OAuth2 con Google.');
    return res.redirect(`${FRONTEND_URL}/?gsc=error&message=${msg}`);
  }
});

app.get('/api/gsc/sites', async (_req, res) => {
  try {
    const sites = await listVerifiedGscSites();
    res.json({ sites });
  } catch (err) {
    const status = err?.statusCode || err?.code || 500;
    const httpStatus = typeof status === 'number' && status >= 400 && status < 600 ? status : 500;
    res.status(httpStatus).json({
      error: err?.message || 'Error consultando propiedades verificadas en Google Search Console.',
    });
  }
});

app.post('/api/projects/:id/sync-gsc', async (req, res) => {
  const projectId = Number(req.params.id);
  const discoverNew = Boolean(
    req.body?.discoverNew === true ||
      req.query.discoverNew === 'true' ||
      req.query.discoverNew === '1',
  );

  try {
    const summary = await syncProjectWithGsc(projectId, { discoverNew });
    res.json(summary);
  } catch (err) {
    const status = err?.statusCode || err?.code || 500;
    const httpStatus = typeof status === 'number' && status >= 400 && status < 600 ? status : 500;
    res.status(httpStatus).json({
      error: err?.message || 'Error sincronizando rankings desde Google Search Console.',
    });
  }
});

// ---------- Export, Reports & Backup ----------
function escapeCsvCell(val) {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function positionToVisibilityWeight(pos) {
  if (!pos || pos <= 0 || pos > 100) return 0;
  if (pos === 1) return 100;
  if (pos === 2) return 85;
  if (pos === 3) return 75;
  if (pos <= 5) return 60;
  if (pos <= 10) return 40;
  if (pos <= 20) return 20;
  if (pos <= 50) return 8;
  return 2;
}

app.get('/api/projects/:id/export/csv', (req, res) => {
  const projectId = Number(req.params.id);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const keywords = getEnrichedProjectKeywords(projectId);
  const headers = [
    'Keyword',
    'Dispositivo',
    'Posicion_Actual',
    'Variacion',
    'Mejor_Posicion',
    'URL',
    'AI_Overview',
    'Fecha',
  ];

  const lines = [
    headers.join(','),
    ...keywords.map((kw) => {
      const posVal =
        kw.latest_position === null || kw.latest_position === undefined
          ? 'Pendiente'
          : kw.latest_position === 0
            ? '>100'
            : String(kw.latest_position);
      const varVal =
        kw.position_change === null || kw.position_change === undefined
          ? ''
          : kw.position_change > 0
            ? `+${kw.position_change}`
            : String(kw.position_change);
      const bestVal = kw.best_position ? String(kw.best_position) : '';
      const aiVal = kw.latest_has_ai_overview ? 'Sí' : 'No';
      const dateVal = kw.latest_checked_at || kw.last_checked_at || '';

      return [
        kw.term,
        kw.device,
        posVal,
        varVal,
        bestVal,
        kw.latest_url_found || '',
        aiVal,
        dateVal,
      ]
        .map(escapeCsvCell)
        .join(',');
    }),
  ];

  const safeSlug = project.domain.replace(/[^a-z0-9.-]+/gi, '-').toLowerCase();
  const dateStamp = new Date().toISOString().slice(0, 10);

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="serptracker-${safeSlug}-${dateStamp}.csv"`,
  );
  // Prepend UTF-8 BOM so Excel renders accents and ñ cleanly
  res.send(`\uFEFF${lines.join('\r\n')}`);
});

app.get('/api/projects/:id/report', (req, res) => {
  const projectId = Number(req.params.id);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    return res.status(404).json({ error: 'Proyecto no encontrado.' });
  }

  const keywords = getEnrichedProjectKeywords(projectId);
  const ranked = keywords.filter(
    (k) => k.latest_position !== null && k.latest_position !== undefined && k.latest_position > 0,
  );
  const avgPosition =
    ranked.length > 0
      ? Number((ranked.reduce((sum, k) => sum + k.latest_position, 0) / ranked.length).toFixed(1))
      : 0;
  const top3 = ranked.filter((k) => k.latest_position <= 3).length;
  const top10 = ranked.filter((k) => k.latest_position <= 10).length;
  const top100 = ranked.filter((k) => k.latest_position <= 100).length;
  const gained = keywords.filter((k) => (k.position_change ?? 0) > 0).length;
  const dropped = keywords.filter((k) => (k.position_change ?? 0) < 0).length;
  const aiOverviewCount = keywords.filter((k) => k.latest_has_ai_overview).length;
  const featuredSnippetCount = keywords.filter((k) => k.latest_has_featured_snippet).length;

  const visibilityScore =
    keywords.length > 0
      ? Number(
          (
            keywords.reduce((sum, k) => sum + positionToVisibilityWeight(k.latest_position), 0) /
            keywords.length
          ).toFixed(1),
        )
      : 0;

  // Daily visibility & average position trend for this project
  const dailyRows = db
    .prepare(`
      SELECT
        substr(r.checked_at, 1, 10) AS date,
        r.position
      FROM rankings r
      INNER JOIN keywords k ON k.id = r.keyword_id
      WHERE k.project_id = ?
      ORDER BY date ASC, r.id ASC
    `)
    .all(projectId);

  const byDate = new Map();
  for (const row of dailyRows) {
    if (!byDate.has(row.date)) {
      byDate.set(row.date, { positions: [], weights: [], top3: 0, top10: 0 });
    }
    const bucket = byDate.get(row.date);
    if (row.position > 0) {
      bucket.positions.push(row.position);
      if (row.position <= 3) bucket.top3 += 1;
      if (row.position <= 10) bucket.top10 += 1;
    }
    bucket.weights.push(positionToVisibilityWeight(row.position));
  }

  const trend = Array.from(byDate.entries())
    .slice(-30)
    .map(([date, bucket]) => ({
      date,
      avg_position:
        bucket.positions.length > 0
          ? Number(
              (
                bucket.positions.reduce((a, b) => a + b, 0) / bucket.positions.length
              ).toFixed(1),
            )
          : null,
      visibility_score:
        bucket.weights.length > 0
          ? Number((bucket.weights.reduce((a, b) => a + b, 0) / bucket.weights.length).toFixed(1))
          : 0,
      top3: bucket.top3,
      top10: bucket.top10,
    }));

  res.json({
    project,
    generated_at: new Date().toISOString(),
    kpis: {
      total_keywords: keywords.length,
      avg_position: avgPosition,
      top3,
      top10,
      top100,
      gained,
      dropped,
      ai_overview_count: aiOverviewCount,
      featured_snippet_count: featuredSnippetCount,
      visibility_score: visibilityScore,
    },
    trend,
    keywords,
  });
});

app.get('/api/export/json', (_req, res) => {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const payload = {
    exported_at: new Date().toISOString(),
    app: 'SERPTracker Pro',
    schema_version: 2,
    tables: {
      projects: db.prepare('SELECT * FROM projects ORDER BY id ASC').all(),
      keywords: db.prepare('SELECT * FROM keywords ORDER BY id ASC').all(),
      rankings: db.prepare('SELECT * FROM rankings ORDER BY id ASC').all().map(serializeRanking),
      api_providers: db
        .prepare('SELECT * FROM api_providers ORDER BY id ASC')
        .all()
        .map((p) => ({ ...p, is_active: Boolean(p.is_active) })),
    },
  };

  res.setHeader(
    'Content-Disposition',
    `attachment; filename="serptracker-backup-${dateStamp}.json"`,
  );
  res.json(payload);
});

app.post('/api/backup/restore', (req, res) => {
  const body = req.body || {};
  const tables = body.tables || body;

  const projects = Array.isArray(tables?.projects) ? tables.projects : null;
  const keywords = Array.isArray(tables?.keywords) ? tables.keywords : null;
  const rankings = Array.isArray(tables?.rankings) ? tables.rankings : null;
  const apiProviders = Array.isArray(tables?.api_providers) ? tables.api_providers : null;

  if (!projects || !keywords || !rankings || !apiProviders) {
    return res.status(400).json({
      error:
        'Archivo de backup inválido. Debe contener tables.projects, tables.keywords, tables.rankings y tables.api_providers.',
    });
  }

  try {
    const insertProject = db.prepare(`
      INSERT INTO projects (id, name, domain, country_code, language, location_name, gsc_site_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertKeyword = db.prepare(`
      INSERT INTO keywords (id, project_id, term, device, target_url, tags, priority, check_frequency, last_checked_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertRanking = db.prepare(`
      INSERT INTO rankings (id, keyword_id, position, url_found, clicks, impressions, has_ai_overview, has_featured_snippet, source, checked_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertProvider = db.prepare(`
      INSERT INTO api_providers (id, label, provider_name, api_key, monthly_limit, used_this_month, reset_day, priority_order, is_active, last_reset_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const now = new Date().toISOString();

    const restoreTx = db.transaction(() => {
      db.prepare('DELETE FROM rankings').run();
      db.prepare('DELETE FROM keywords').run();
      db.prepare('DELETE FROM projects').run();
      db.prepare('DELETE FROM api_providers').run();

      for (const p of projects) {
        insertProject.run(
          p.id ?? null,
          String(p.name || 'Proyecto'),
          String(p.domain || ''),
          String(p.country_code || 'es'),
          String(p.language || 'es'),
          String(p.location_name || 'Madrid, Spain'),
          p.gsc_site_url ?? null,
          p.created_at || now,
        );
      }

      for (const k of keywords) {
        insertKeyword.run(
          k.id ?? null,
          Number(k.project_id),
          String(k.term || ''),
          k.device === 'mobile' ? 'mobile' : 'desktop',
          k.target_url ?? null,
          String(k.tags ?? ''),
          ['high', 'medium', 'low'].includes(k.priority) ? k.priority : 'medium',
          ['daily', 'weekly', 'manual'].includes(k.check_frequency) ? k.check_frequency : 'weekly',
          k.last_checked_at ?? null,
          k.created_at || now,
        );
      }

      for (const r of rankings) {
        insertRanking.run(
          r.id ?? null,
          Number(r.keyword_id),
          Math.max(0, Number(r.position) || 0),
          r.url_found ?? null,
          Number(r.clicks) || 0,
          Number(r.impressions) || 0,
          r.has_ai_overview ? 1 : 0,
          r.has_featured_snippet ? 1 : 0,
          r.source === 'gsc' ? 'gsc' : 'serp',
          r.checked_at || now,
        );
      }

      for (const prov of apiProviders) {
        insertProvider.run(
          prov.id ?? null,
          String(prov.label || prov.provider_name || 'API'),
          prov.provider_name,
          String(prov.api_key || 'RESTORE_UPDATE_KEY'),
          Math.max(0, Number(prov.monthly_limit) || 100),
          Math.max(0, Number(prov.used_this_month) || 0),
          Math.min(31, Math.max(1, Number(prov.reset_day) || 1)),
          Number(prov.priority_order) || 1,
          prov.is_active ? 1 : 0,
          prov.last_reset_at ?? null,
        );
      }
    });

    restoreTx();

    res.json({
      restored_at: now,
      counts: {
        projects: projects.length,
        keywords: keywords.length,
        rankings: rankings.length,
        api_providers: apiProviders.length,
      },
    });
  } catch (err) {
    res.status(400).json({
      error: `No se pudo restaurar el backup: ${err?.message || 'Error de integridad en SQLite'}`,
    });
  }
});

app.get('/api/export/csv', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        p.name AS project_name,
        p.domain,
        p.country_code,
        p.location_name,
        k.term,
        k.device,
        k.priority,
        k.check_frequency,
        k.tags,
        r.position,
        r.url_found,
        r.clicks,
        r.impressions,
        r.has_ai_overview,
        r.has_featured_snippet,
        r.source,
        r.checked_at
      FROM keywords k
      INNER JOIN projects p ON p.id = k.project_id
      LEFT JOIN rankings r ON r.keyword_id = k.id
      ORDER BY p.name ASC, k.term ASC, r.checked_at DESC
    `)
    .all();

  const headers = [
    'project_name',
    'domain',
    'country_code',
    'location_name',
    'term',
    'device',
    'priority',
    'check_frequency',
    'tags',
    'position',
    'url_found',
    'clicks',
    'impressions',
    'has_ai_overview',
    'has_featured_snippet',
    'source',
    'checked_at',
  ];

  const lines = [
    headers.join(','),
    ...rows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
  ];

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="serptracker-rankings.csv"');
  res.send(`\uFEFF${lines.join('\r\n')}`);
});

app.get('/api/backup/sqlite', (_req, res) => {
  if (!fs.existsSync(DB_PATH)) {
    return res.status(404).json({ error: 'Archivo de base de datos no encontrado.' });
  }
  res.download(DB_PATH, 'serptracker.db');
});

app.listen(PORT, () => {
  console.log(`[SERPTracker Pro API] Escuchando en http://localhost:${PORT}`);
  console.log(`[SERPTracker Pro API] SQLite DB: ${DB_PATH}`);
});
