-- N-Bus Bewerbungen – Datenbank (Cloudflare D1)
-- Im Cloudflare-Dashboard: D1 → nbus-bewerbung → Console → alles einfügen → Execute

CREATE TABLE IF NOT EXISTS applications (
  id               TEXT PRIMARY KEY,
  discord_id       TEXT NOT NULL UNIQUE,
  discord_name     TEXT,
  discord_created  INTEGER,
  discord_joined   INTEGER,
  roblox_id        TEXT UNIQUE,
  roblox_name      TEXT,
  roblox_created   INTEGER,
  roblox_code      TEXT,
  roblox_verified  INTEGER NOT NULL DEFAULT 0,
  roblox_last_check INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'verify',
  questions        TEXT,
  answers          TEXT NOT NULL DEFAULT '{}',
  used_ms          INTEGER NOT NULL DEFAULT 0,
  last_beat        INTEGER,
  started_at       INTEGER,
  submitted_at     INTEGER,
  pauses           INTEGER NOT NULL DEFAULT 0,
  focus_lost       INTEGER NOT NULL DEFAULT 0,
  hidden_ms        INTEGER NOT NULL DEFAULT 0,
  timed_out        INTEGER NOT NULL DEFAULT 0,
  mc_score         INTEGER,
  mc_max           INTEGER,
  ai               TEXT NOT NULL DEFAULT '{}',
  ratings          TEXT NOT NULL DEFAULT '{}',
  ip_hash          TEXT,
  ua               TEXT,
  note             TEXT,
  reply            TEXT,
  decided_by       TEXT,
  decided_at       INTEGER,
  created_at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_app_status ON applications(status);
CREATE INDEX IF NOT EXISTS idx_app_ip ON applications(ip_hash);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  name       TEXT,
  is_admin   INTEGER NOT NULL DEFAULT 0,
  expires    INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS oauth_states (
  state   TEXT PRIMARY KEY,
  mode    TEXT NOT NULL,
  expires INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     INTEGER NOT NULL,
  actor  TEXT,
  action TEXT,
  app_id TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_app ON audit(app_id);

CREATE TABLE IF NOT EXISTS rate (
  k     TEXT PRIMARY KEY,
  n     INTEGER NOT NULL,
  reset INTEGER NOT NULL
);
