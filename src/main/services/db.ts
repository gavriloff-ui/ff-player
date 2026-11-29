import Database from 'better-sqlite3'
import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const SCHEMA_V1 = `
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  login TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS channels (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  logo TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  source_file TEXT NOT NULL,
  play_file TEXT NOT NULL,
  mime TEXT NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  width INTEGER,
  height INTEGER,
  size_bytes INTEGER NOT NULL DEFAULT 0,
  thumb TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  config_json TEXT NOT NULL DEFAULT '{}',
  enabled INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES ad_assets(id) ON DELETE CASCADE,
  schedule_id TEXT REFERENCES schedules(id) ON DELETE SET NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  priority INTEGER NOT NULL DEFAULT 0,
  weight INTEGER NOT NULL DEFAULT 1,
  starts_at TEXT,
  ends_at TEXT,
  days_mask INTEGER NOT NULL DEFAULT 127,
  time_from TEXT,
  time_to TEXT,
  max_per_day INTEGER,
  min_gap_min INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ad_plays (
  id TEXT PRIMARY KEY,
  campaign_id TEXT,
  asset_id TEXT NOT NULL,
  channel_id TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  watched_ms INTEGER NOT NULL DEFAULT 0,
  completed INTEGER NOT NULL DEFAULT 0,
  trigger TEXT NOT NULL DEFAULT 'schedule'
);

CREATE TABLE IF NOT EXISTS channel_sessions (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  seconds INTEGER NOT NULL DEFAULT 0,
  errors INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS system_events (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL,
  code TEXT NOT NULL,
  message TEXT NOT NULL,
  meta_json TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_ad_plays_started_at ON ad_plays(started_at);
CREATE INDEX IF NOT EXISTS idx_channel_sessions_started_at ON channel_sessions(started_at);
CREATE INDEX IF NOT EXISTS idx_system_events_created_at ON system_events(created_at);
`

let db: Database.Database | null = null

export function initDb(): Database.Database {
  if (db) {
    return db
  }

  const dataDir = join(app.getPath('userData'), 'data')
  mkdirSync(dataDir, { recursive: true })

  db = new Database(join(dataDir, 'ff-player.db'))
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)

  return db
}

export function getDb(): Database.Database {
  if (!db) {
    throw new Error('Database is not initialized')
  }
  return db
}

export function closeDb(): void {
  if (db) {
    db.close()
    db = null
  }
}

function migrate(database: Database.Database): void {
  const version = database.pragma('user_version', { simple: true }) as number

  if (version < 1) {
    database.exec(SCHEMA_V1)
    database.pragma('user_version = 2')
  } else if (version < 2) {
    database.exec('ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1')
    database.pragma('user_version = 2')
  }

  if (version < 3) {
    database.exec(`
      CREATE TABLE campaign_items (
        id TEXT PRIMARY KEY,
        campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
        asset_id TEXT NOT NULL REFERENCES ad_assets(id) ON DELETE CASCADE,
        sort_order INTEGER NOT NULL,
        repeats INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX idx_campaign_items_campaign ON campaign_items(campaign_id, sort_order);
      INSERT INTO campaign_items (id, campaign_id, asset_id, sort_order, repeats)
      SELECT lower(hex(randomblob(16))), id, asset_id, 0, 1 FROM campaigns;
    `)
    database.pragma('user_version = 3')
  }

  if (version < 4) {
    database.exec(`
      CREATE TABLE IF NOT EXISTS radio_stations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        url TEXT NOT NULL UNIQUE,
        logo TEXT,
        genre TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_radio_stations_sort ON radio_stations(sort_order);
    `)
    database.pragma('user_version = 4')
  }
}
