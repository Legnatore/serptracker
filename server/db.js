import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = path.join(__dirname, 'data');
export const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'serptracker.db');

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

// Performance and integrity pragmas
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

export function initializeDatabase(database = db) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      domain TEXT NOT NULL,
      country_code TEXT NOT NULL DEFAULT 'es',
      language TEXT NOT NULL DEFAULT 'es',
      location_name TEXT NOT NULL DEFAULT 'Madrid, Spain',
      gsc_site_url TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS keywords (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      project_id INTEGER NOT NULL,
      term TEXT NOT NULL,
      device TEXT NOT NULL DEFAULT 'desktop' CHECK (device IN ('desktop', 'mobile')),
      target_url TEXT DEFAULT NULL,
      tags TEXT NOT NULL DEFAULT '',
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('high', 'medium', 'low')),
      check_frequency TEXT NOT NULL DEFAULT 'weekly' CHECK (check_frequency IN ('daily', 'weekly', 'manual')),
      last_checked_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rankings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      keyword_id INTEGER NOT NULL,
      position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
      url_found TEXT DEFAULT NULL,
      clicks INTEGER NOT NULL DEFAULT 0,
      impressions INTEGER NOT NULL DEFAULT 0,
      has_ai_overview INTEGER NOT NULL DEFAULT 0 CHECK (has_ai_overview IN (0, 1)),
      has_featured_snippet INTEGER NOT NULL DEFAULT 0 CHECK (has_featured_snippet IN (0, 1)),
      source TEXT NOT NULL DEFAULT 'serp' CHECK (source IN ('serp', 'gsc')),
      checked_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (keyword_id) REFERENCES keywords(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS api_providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      label TEXT NOT NULL,
      provider_name TEXT NOT NULL CHECK (provider_name IN ('cloro', 'serpstack', 'scraperapi', 'scrapingdog')),
      api_key TEXT NOT NULL,
      monthly_limit INTEGER NOT NULL DEFAULT 100 CHECK (monthly_limit >= 0),
      used_this_month INTEGER NOT NULL DEFAULT 0 CHECK (used_this_month >= 0),
      reset_day INTEGER NOT NULL DEFAULT 1 CHECK (reset_day BETWEEN 1 AND 31),
      priority_order INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      last_reset_at TEXT DEFAULT NULL
    );

    CREATE TABLE IF NOT EXISTS gsc_credentials (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL,
      client_secret TEXT NOT NULL,
      refresh_token TEXT DEFAULT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_keywords_project_id
      ON keywords(project_id);

    CREATE INDEX IF NOT EXISTS idx_keywords_project_term_device
      ON keywords(project_id, term, device);

    CREATE INDEX IF NOT EXISTS idx_rankings_keyword_checked
      ON rankings(keyword_id, checked_at DESC);

    CREATE INDEX IF NOT EXISTS idx_rankings_source_checked
      ON rankings(source, checked_at DESC);

    CREATE INDEX IF NOT EXISTS idx_api_providers_priority
      ON api_providers(is_active DESC, priority_order ASC);
  `);

  // Safe migration for existing databases created prior to last_reset_at
  const providerCols = database.prepare('PRAGMA table_info(api_providers)').all();
  if (!providerCols.some((col) => col.name === 'last_reset_at')) {
    database.exec('ALTER TABLE api_providers ADD COLUMN last_reset_at TEXT DEFAULT NULL');
  }

  return database;
}

initializeDatabase(db);

export default db;
