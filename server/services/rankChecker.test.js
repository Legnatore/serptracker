import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../db.js';
import {
  checkKeywordRank,
  checkProjectKeywords,
  domainMatches,
  isKeywordDue,
  normalizeDomain,
  parseSerpResults,
  resetMonthlyQuotasIfDue,
  serpAdapters,
} from './rankChecker.js';

const tempDbs = [];

function createTestDb() {
  const filePath = path.join(
    os.tmpdir(),
    `serptracker-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`,
  );
  tempDbs.push(filePath);
  const testDb = new Database(filePath);
  testDb.pragma('foreign_keys = ON');
  initializeDatabase(testDb);
  return testDb;
}

afterEach(() => {
  while (tempDbs.length > 0) {
    const file = tempDbs.pop();
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        fs.unlinkSync(`${file}${suffix}`);
      } catch {
        // ignore missing temp files
      }
    }
  }
});

describe('rankChecker - Domain normalization & SERP parsing', () => {
  it('cleans protocols, www, paths and trailing slashes', () => {
    assert.equal(normalizeDomain('https://www.MiDominio.com/es/seo/'), 'midominio.com');
    assert.equal(normalizeDomain('http://midominio.com/'), 'midominio.com');
    assert.equal(normalizeDomain('www.blog.midominio.com'), 'blog.midominio.com');
    assert.equal(domainMatches('https://blog.midominio.com/post', 'https://www.midominio.com/'), true);
    assert.equal(domainMatches('https://notmidominio.com/post', 'midominio.com'), false);
  });

  it('extracts first organic rank 1..100, url_found, ai_overview and featured_snippet', () => {
    const raw = {
      ai_overview: { text: 'Resumen AI' },
      answer_box: { snippet: 'Featured snippet' },
      organic_results: [
        { position: 1, url: 'https://competitor.com/a' },
        { position: 2, url: 'https://www.midominio.com/guia-seo' },
        { position: 5, url: 'https://midominio.com/otra-url' },
      ],
    };

    const parsed = parseSerpResults(raw, 'https://www.midominio.com/');
    assert.equal(parsed.position, 2);
    assert.equal(parsed.url_found, 'https://www.midominio.com/guia-seo');
    assert.equal(parsed.has_ai_overview, true);
    assert.equal(parsed.has_featured_snippet, true);
  });

  it('handles 0-based ScraperAPI positions and returns 0 when outside top 100', () => {
    const zeroBased = {
      organic_results: [
        { position: 0, link: 'https://a.com' },
        { position: 1, link: 'https://midominio.com/landing' },
      ],
    };
    const parsedZero = parseSerpResults(zeroBased, 'midominio.com');
    assert.equal(parsedZero.position, 2);
    assert.equal(parsedZero.url_found, 'https://midominio.com/landing');

    const outside = {
      organic_results: [
        { position: 1, link: 'https://other.com' },
        { position: 101, link: 'https://midominio.com/deep' },
      ],
    };
    const parsedOut = parseSerpResults(outside, 'midominio.com');
    assert.equal(parsedOut.position, 0);
    assert.equal(parsedOut.url_found, null);
  });
});

describe('rankChecker - Monthly quota auto-reset', () => {
  it('resets providers whose cycle has rolled past reset_day without resetting current cycle', () => {
    const testDb = createTestDb();
    testDb
      .prepare(`
        INSERT INTO api_providers (label, provider_name, api_key, monthly_limit, used_this_month, reset_day, priority_order, is_active, last_reset_at)
        VALUES
          ('Due Reset', 'cloro', 'k1', 250, 120, 5, 1, 1, '2026-11-06T00:00:00.000Z'),
          ('Not Due Yet', 'serpstack', 'k2', 100, 42, 20, 2, 1, '2026-11-21T00:00:00.000Z')
      `)
      .run();

    const resets = resetMonthlyQuotasIfDue(testDb, new Date('2026-12-06T12:00:00.000Z'));
    assert.equal(resets.length, 1);
    assert.equal(resets[0].label, 'Due Reset');

    const rows = testDb.prepare('SELECT label, used_this_month FROM api_providers ORDER BY priority_order').all();
    assert.equal(rows[0].used_this_month, 0);
    assert.equal(rows[1].used_this_month, 42);

    // Calling again next day in same cycle should NOT reset accrued usage
    testDb.prepare("UPDATE api_providers SET used_this_month = 7 WHERE label = 'Due Reset'").run();
    const secondPass = resetMonthlyQuotasIfDue(testDb, new Date('2026-12-07T12:00:00.000Z'));
    assert.equal(secondPass.length, 0);
    const after = testDb.prepare("SELECT used_this_month FROM api_providers WHERE label = 'Due Reset'").get();
    assert.equal(after.used_this_month, 7);
    testDb.close();
  });
});

describe('rankChecker - Modular adapters & automatic 429/403 failover', () => {
  it('calls exact provider endpoints with geolocation params', async () => {
    const calls = [];
    const mockFetch = async (url, options) => {
      calls.push({ url, options });
      return {
        status: 200,
        ok: true,
        text: async () => JSON.stringify({ organic_results: [] }),
      };
    };

    const params = {
      apiKey: 'secret_key',
      term: 'agencia seo',
      location_name: 'Madrid, Spain',
      country_code: 'es',
      language: 'es',
      device: 'mobile',
    };

    await serpAdapters.cloro(params, { fetchImpl: mockFetch });
    await serpAdapters.serpstack(params, { fetchImpl: mockFetch });
    await serpAdapters.scraperapi(params, { fetchImpl: mockFetch });
    await serpAdapters.scrapingdog(params, { fetchImpl: mockFetch });

    assert.equal(calls[0].url, 'https://api.cloro.dev/v1/serp');
    assert.equal(calls[0].options.method, 'POST');
    assert.match(calls[1].url, /^http:\/\/api\.serpstack\.com\/search\?/);
    assert.match(calls[2].url, /^https:\/\/api\.scraperapi\.com\/structured\/google\/search\?/);
    assert.match(calls[3].url, /^https:\/\/api\.scrapingdog\.com\/google\?/);
    assert.match(calls[3].url, /mob_search=true/);
  });

  it('fails over automatically on HTTP 429 and 403 and marks exhausted providers at limit', async () => {
    const testDb = createTestDb();
    const projId = testDb
      .prepare("INSERT INTO projects (name, domain, country_code, language, location_name) VALUES ('Demo', 'midominio.com', 'es', 'es', 'Madrid, Spain')")
      .run().lastInsertRowid;
    const kwId = testDb
      .prepare("INSERT INTO keywords (project_id, term, device, check_frequency) VALUES (?, 'consultor seo', 'desktop', 'daily')")
      .run(projId).lastInsertRowid;

    testDb
      .prepare(`
        INSERT INTO api_providers (label, provider_name, api_key, monthly_limit, used_this_month, reset_day, priority_order, is_active, last_reset_at)
        VALUES
          ('Cloro #1', 'cloro', 'k1', 250, 10, 1, 1, 1, '2026-12-01T00:00:00.000Z'),
          ('SerpStack #2', 'serpstack', 'k2', 100, 5, 1, 2, 1, '2026-12-01T00:00:00.000Z'),
          ('ScraperAPI #3', 'scraperapi', 'k3', 1000, 0, 1, 3, 1, '2026-12-01T00:00:00.000Z')
      `)
      .run();

    const failoverEvents = [];
    const mockFetch = async (url) => {
      if (url.includes('cloro.dev')) {
        return { status: 429, ok: false, text: async () => JSON.stringify({ error: 'Rate limit' }) };
      }
      if (url.includes('serpstack.com')) {
        return { status: 403, ok: false, text: async () => JSON.stringify({ error: 'Quota exceeded' }) };
      }
      return {
        status: 200,
        ok: true,
        text: async () =>
          JSON.stringify({
            featured_snippet: { title: 'Snippet' },
            organic_results: [
              { position: 1, link: 'https://other.com' },
              { position: 2, link: 'https://other2.com' },
              { position: 3, link: 'https://www.midominio.com/consultor-seo/' },
            ],
          }),
      };
    };

    const result = await checkKeywordRank(kwId, {
      database: testDb,
      fetchImpl: mockFetch,
      now: new Date('2026-12-01T12:00:00.000Z'),
      onEvent: (eventName, payload) => {
        if (eventName === 'failover') failoverEvents.push(payload);
      },
    });

    assert.equal(failoverEvents.length, 2);
    assert.equal(result.provider_used.provider_name, 'scraperapi');
    assert.equal(result.ranking.position, 3);
    assert.equal(result.ranking.source, 'serp');
    assert.equal(result.ranking.has_featured_snippet, true);

    const providers = testDb
      .prepare('SELECT provider_name, used_this_month, monthly_limit FROM api_providers ORDER BY priority_order')
      .all();
    assert.equal(providers[0].used_this_month, 250); // marked at limit after 429
    assert.equal(providers[1].used_this_month, 100); // marked at limit after 403
    assert.equal(providers[2].used_this_month, 1); // incremented by 1

    const kwRow = testDb.prepare('SELECT last_checked_at FROM keywords WHERE id = ?').get(kwId);
    assert.ok(kwRow.last_checked_at);
    testDb.close();
  });
});

describe('rankChecker - check_frequency due logic & batch simulator', () => {
  it('filters due keywords accurately (daily > 24h, weekly > 7d, ignores manual)', async () => {
    const now = new Date('2026-12-10T12:00:00.000Z');
    assert.equal(isKeywordDue({ check_frequency: 'manual', last_checked_at: null }, now), false);
    assert.equal(isKeywordDue({ check_frequency: 'daily', last_checked_at: null }, now), true);
    assert.equal(
      isKeywordDue({ check_frequency: 'daily', last_checked_at: '2026-12-10T01:00:00.000Z' }, now),
      false,
    );
    assert.equal(
      isKeywordDue({ check_frequency: 'daily', last_checked_at: '2026-12-09T10:00:00.000Z' }, now),
      true,
    );
    assert.equal(
      isKeywordDue({ check_frequency: 'weekly', last_checked_at: '2026-12-05T12:00:00.000Z' }, now),
      false,
    );
    assert.equal(
      isKeywordDue({ check_frequency: 'weekly', last_checked_at: '2026-12-02T11:00:00.000Z' }, now),
      true,
    );

    const testDb = createTestDb();
    const projId = testDb
      .prepare("INSERT INTO projects (name, domain) VALUES ('Batch', 'midominio.com')")
      .run().lastInsertRowid;

    testDb
      .prepare(`
        INSERT INTO keywords (project_id, term, check_frequency, last_checked_at)
        VALUES
          (?, 'kw manual', 'manual', NULL),
          (?, 'kw daily fresh', 'daily', '2026-12-10T06:00:00.000Z'),
          (?, 'kw daily due', 'daily', '2026-12-08T06:00:00.000Z'),
          (?, 'kw weekly due', 'weekly', '2026-12-01T06:00:00.000Z')
      `)
      .run(projId, projId, projId, projId);

    const events = [];
    const summary = await checkProjectKeywords(projId, {
      onlyDue: true,
      delayMs: 0,
      simulate: true,
      database: testDb,
      now,
      onEvent: (name, data) => events.push({ name, data }),
    });

    assert.equal(summary.total, 2);
    assert.equal(summary.completed, 2);
    assert.equal(summary.skipped, 2);
    assert.equal(events.filter((e) => e.name === 'result').length, 2);
    assert.equal(events.at(-1).name, 'complete');
    testDb.close();
  });
});
