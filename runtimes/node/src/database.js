"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const dataDirectory = process.env.ORBIT_DATA_DIR || path.resolve(process.cwd(), "data");
fs.mkdirSync(dataDirectory, { recursive: true });
const databasePath = path.join(dataDirectory, "orbit.sqlite");
const db = new DatabaseSync(databasePath);

const schema = [
"PRAGMA journal_mode = WAL;",
"PRAGMA foreign_keys = ON;",
"CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS admin_sessions (token_hash TEXT PRIMARY KEY, admin_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE CASCADE, csrf_token TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT NOT NULL UNIQUE COLLATE NOCASE, display_name TEXT NOT NULL, email TEXT, notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS user_policies (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, suspended INTEGER NOT NULL DEFAULT 0 CHECK(suspended IN (0,1)), suspension_reason TEXT, max_bookings_per_day INTEGER NOT NULL DEFAULT 10 CHECK(max_bookings_per_day BETWEEN 1 AND 50), max_session_minutes INTEGER NOT NULL DEFAULT 120 CHECK(max_session_minutes BETWEEN 1 AND 480), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS guest_passes (id INTEGER PRIMARY KEY AUTOINCREMENT, code_hash TEXT NOT NULL UNIQUE, guest_name TEXT NOT NULL, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL, expires_at TEXT NOT NULL, max_bookings INTEGER NOT NULL DEFAULT 1 CHECK(max_bookings BETWEEN 1 AND 10), bookings_count INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS locations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, address TEXT, opening_time TEXT, closing_time TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS rooms (id INTEGER PRIMARY KEY AUTOINCREMENT, location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE RESTRICT, name TEXT NOT NULL COLLATE NOCASE, description TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(location_id,name));",
"CREATE TABLE IF NOT EXISTS computers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, hostname TEXT, location TEXT, status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online','offline','maintenance')), last_seen TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS reservation_queue (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT, computer_id INTEGER REFERENCES computers(id) ON DELETE SET NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, notes TEXT, status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','promoted','cancelled')), reservation_id INTEGER REFERENCES reservations(id) ON DELETE SET NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE INDEX IF NOT EXISTS idx_queue_waiting ON reservation_queue(status,created_at);",
"CREATE TABLE IF NOT EXISTS reservations (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT, computer_id INTEGER REFERENCES computers(id) ON DELETE SET NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed')), notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS computer_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT, computer_id INTEGER NOT NULL REFERENCES computers(id) ON DELETE RESTRICT, started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, ended_at TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')));",
"CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL, action TEXT NOT NULL, details TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE INDEX IF NOT EXISTS idx_reservations_start ON reservations(starts_at);",
"CREATE INDEX IF NOT EXISTS idx_sessions_status ON computer_sessions(status);",
"CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);",
"CREATE INDEX IF NOT EXISTS idx_guest_passes_expiry ON guest_passes(expires_at,active);"
].join("\n");
db.exec(schema);
// Windows workstation client identity and end-user credentials. Tokens and pairing codes
// are stored only as SHA-256 hashes; plaintext secrets are returned once at creation.
db.exec(`
CREATE TABLE IF NOT EXISTS workstation_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  computer_id INTEGER NOT NULL UNIQUE REFERENCES computers(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  last_seen TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS device_pairing_codes (
  code_hash TEXT PRIMARY KEY,
  computer_id INTEGER NOT NULL REFERENCES computers(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS user_credentials (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_device_pairing_expiry ON device_pairing_codes(expires_at);
CREATE TABLE IF NOT EXISTS device_user_sessions (
  token_hash TEXT PRIMARY KEY,
  device_id INTEGER NOT NULL REFERENCES workstation_devices(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_device_user_session_expiry ON device_user_sessions(expires_at);
`);
const sessionColumns = new Set(db.prepare("PRAGMA table_info(computer_sessions)").all().map(column => column.name));
if (!sessionColumns.has("expires_at")) db.exec("ALTER TABLE computer_sessions ADD COLUMN expires_at TEXT");
db.exec("INSERT OR IGNORE INTO user_policies(user_id) SELECT id FROM users");
const computerColumns = new Set(db.prepare("PRAGMA table_info(computers)").all().map(column => column.name));
if (!computerColumns.has("room_id")) db.exec("ALTER TABLE computers ADD COLUMN room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL");
// Additive reservation-arrival fields; safe for existing ORBIT databases.
const reservationColumns = new Set(db.prepare("PRAGMA table_info(reservations)").all().map(column => column.name));
if (!reservationColumns.has("checked_in_at")) db.exec("ALTER TABLE reservations ADD COLUMN checked_in_at TEXT");
if (!reservationColumns.has("no_show_at")) db.exec("ALTER TABLE reservations ADD COLUMN no_show_at TEXT");
module.exports = { db, databasePath };
