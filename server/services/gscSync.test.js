import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import Database from 'better-sqlite3';
import { initializeDatabase } from '../db.js';
import {
  GSC_REDIRECT_URI,
  GSC_SCOPE,
  aggregateGscRows,
  exchangeGscCallbackCode,
  generateGscAuthUrl,
  getGscCredentialsRecord,
  listVerifiedGscSites,
  saveGscCredentials,
  syncProjectWithGsc,
} from './gscSync.js';

const tempDbs = [];

function createTestDb() {
  const filePath = path.join(
    os.tmpdir(),
    `serptracker-gsc-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`,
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

describe('gscSync - OAuth2 credentials, auth URL, callback & sites', () => {
  it('saves client credentials, builds official OAuth2 URL, and stores refresh_token on callback', async () => {
    const testDb = createTestDb();

    const saved = saveGscCredentials(
      { client_id: 'my-client.apps.googleusercontent.com', client_secret: 'my-secret' },
      testDb,
    );
    assert.equal(saved.configured, true);
    assert.equal(saved.connected, false);

    const { auth_url, redirect_uri, scope } = generateGscAuthUrl({ database: testDb });
    assert.equal(redirect_uri, GSC_REDIRECT_URI);
    assert.equal(scope, GSC_SCOPE);

    const parsedUrl = new URL(auth_url);
    assert.equal(parsedUrl.searchParams.get('client_id'), 'my-client.apps.googleusercontent.com');
    assert.equal(parsedUrl.searchParams.get('redirect_uri'), 'http://localhost:3001/api/gsc/callback');
    assert.equal(parsedUrl.searchParams.get('scope'), 'https://www.googleapis.com/auth/webmasters.readonly');
    assert.equal(parsedUrl.searchParams.get('access_type'), 'offline');
    assert.equal(parsedUrl.searchParams.get('prompt'), 'consent');

    const mockOAuthClient = {
      async getToken(code) {
        assert.equal(code, 'auth_code_123');
        return { tokens: { access_token: 'acc', refresh_token: '1//refresh_saved' } };
      },
    };

    const callbackResult = await exchangeGscCallbackCode('auth_code_123', {
      database: testDb,
      oauth2Client: mockOAuthClient,
    });
    assert.equal(callbackResult.connected, true);

    const record = getGscCredentialsRecord(testDb);
    assert.equal(record.refresh_token, '1//refresh_saved');

    // Updating client credentials without passing refresh_token preserves existing refresh_token
    const reSaved = saveGscCredentials(
      { client_id: 'my-client-v2.apps.googleusercontent.com', client_secret: 'my-secret-v2' },
      testDb,
    );
    assert.equal(reSaved.connected, true);
    assert.equal(getGscCredentialsRecord(testDb).refresh_token, '1//refresh_saved');

    testDb.close();
  });

  it('lists only verified Search Console sites', async () => {
    const mockSc = {
      sites: {
        async list() {
          return {
            data: {
              siteEntry: [
                { siteUrl: 'https://midominio.com/', permissionLevel: 'siteOwner' },
                { siteUrl: 'sc-domain:midominio.com', permissionLevel: 'siteFullUser' },
                { siteUrl: 'https://sinverificar.com/', permissionLevel: 'siteUnverifiedUser' },
              ],
            },
          };
        },
      },
    };

    const sites = await listVerifiedGscSites({ searchconsoleClient: mockSc });
    assert.equal(sites.length, 2);
    assert.deepEqual(
      sites.map((s) => ({ siteUrl: s.siteUrl, type: s.type })),
      [
        { siteUrl: 'https://midominio.com/', type: 'url_prefix' },
        { siteUrl: 'sc-domain:midominio.com', type: 'domain' },
      ],
    );
  });
});

describe('gscSync - 7-day searchanalytics sync & discoverNew top 30', () => {
  it('aggregates query/page/device rows, matches existing keywords, and discovers top 30 with zero SERP credits spent', async () => {
    const testDb = createTestDb();

    // Insert an active SERP provider to confirm 0 credits are consumed by GSC sync
    testDb
      .prepare(`
        INSERT INTO api_providers (label, provider_name, api_key, monthly_limit, used_this_month, reset_day, priority_order, is_active)
        VALUES ('Cloro', 'cloro', 'k1', 250, 0, 1, 1, 1)
      `)
      .run();

    const projectId = testDb
      .prepare(`
        INSERT INTO projects (name, domain, country_code, language, location_name, gsc_site_url)
        VALUES ('Mi Sitio', 'midominio.com', 'es', 'es', 'Madrid, Spain', 'sc-domain:midominio.com')
      `)
      .run().lastInsertRowid;

    const existingKwId = testDb
      .prepare(`
        INSERT INTO keywords (project_id, term, device, check_frequency)
        VALUES (?, 'Agencia SEO Madrid', 'desktop', 'daily')
      `)
      .run(projectId).lastInsertRowid;

    // Build mock GSC response: 2 rows for the same tracked query/device (2 pages) + 35 untracked queries
    const mockRows = [
      {
        keys: ['agencia seo madrid', 'https://midominio.com/agencia-seo/', 'DESKTOP'],
        clicks: 40,
        impressions: 800,
        position: 2.3,
      },
      {
        keys: ['agencia seo madrid', 'https://midominio.com/blog/seo/', 'DESKTOP'],
        clicks: 5,
        impressions: 200,
        position: 8.8,
      },
    ];

    for (let i = 1; i <= 35; i += 1) {
      mockRows.push({
        keys: [`consulta nueva ${i}`, `https://midominio.com/p-${i}`, i % 2 === 0 ? 'MOBILE' : 'DESKTOP'],
        clicks: i * 2,
        impressions: i * 100, // query 35 has 3500 impressions down to query 1 with 100
        position: 4.4 + (i % 5),
      });
    }

    let capturedQueryArgs = null;
    const mockSc = {
      searchanalytics: {
        async query(args) {
          capturedQueryArgs = args;
          return { data: { rows: mockRows } };
        },
      },
    };

    const now = new Date('2026-12-08T10:00:00.000Z');
    const summary = await syncProjectWithGsc(projectId, {
      discoverNew: true,
      database: testDb,
      searchconsoleClient: mockSc,
      now,
    });

    // Verify 7-day window & dimensions
    assert.equal(capturedQueryArgs.siteUrl, 'sc-domain:midominio.com');
    assert.equal(capturedQueryArgs.requestBody.startDate, '2026-12-01');
    assert.equal(capturedQueryArgs.requestBody.endDate, '2026-12-08');
    assert.deepEqual(capturedQueryArgs.requestBody.dimensions, ['query', 'page', 'device']);

    // Verify matched existing keyword + top 30 discovered (out of 35)
    assert.equal(summary.matched_keywords, 1);
    assert.equal(summary.discovered_keywords, 30);
    assert.equal(summary.rankings_saved, 31);

    // Weighted position for 'agencia seo madrid': (2.3*800 + 8.8*200)/1000 = 3.6 -> rounded 4
    const matchedRanking = testDb
      .prepare('SELECT * FROM rankings WHERE keyword_id = ?')
      .get(existingKwId);
    assert.equal(matchedRanking.position, 4);
    assert.equal(matchedRanking.url_found, 'https://midominio.com/agencia-seo/');
    assert.equal(matchedRanking.clicks, 45);
    assert.equal(matchedRanking.impressions, 1000);
    assert.equal(matchedRanking.source, 'gsc');

    // Verify top discovered query is #35 (3500 impressions) and lowest is #6 (600 impressions)
    assert.equal(summary.discovered[0].term, 'consulta nueva 35');
    assert.equal(summary.discovered[29].term, 'consulta nueva 6');

    // Verify 0 external SERP API credits were used
    const provider = testDb.prepare('SELECT used_this_month FROM api_providers').get();
    assert.equal(provider.used_this_month, 0);

    // Verify aggregateGscRows handles TABLET -> mobile cleanly
    const tabletAgg = aggregateGscRows([
      { keys: ['kw tablet', 'https://midominio.com/t', 'TABLET'], clicks: 3, impressions: 50, position: 6.7 },
    ]);
    assert.equal(tabletAgg[0].device, 'mobile');
    assert.equal(tabletAgg[0].position, 7);

    testDb.close();
  });
});
