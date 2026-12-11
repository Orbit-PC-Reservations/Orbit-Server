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
"CREATE TABLE IF NOT EXISTS computers (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, hostname TEXT, location TEXT, status TEXT NOT NULL DEFAULT 'offline' CHECK (status IN ('online','offline','maintenance')), last_seen TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS reservations (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT, computer_id INTEGER REFERENCES computers(id) ON DELETE SET NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed')), notes TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE TABLE IF NOT EXISTS computer_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT, computer_id INTEGER NOT NULL REFERENCES computers(id) ON DELETE RESTRICT, started_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, ended_at TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')));",
"CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, admin_id INTEGER REFERENCES admins(id) ON DELETE SET NULL, action TEXT NOT NULL, details TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);",
"CREATE INDEX IF NOT EXISTS idx_reservations_start ON reservations(starts_at);",
"CREATE INDEX IF NOT EXISTS idx_sessions_status ON computer_sessions(status);",
"CREATE INDEX IF NOT EXISTS idx_admin_sessions_expiry ON admin_sessions(expires_at);"
].join("\n");
db.exec(schema);
module.exports = { db, databasePath };
