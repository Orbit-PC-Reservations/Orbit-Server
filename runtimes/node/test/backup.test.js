"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { spawnSync } = require("node:child_process");
const { createBackup, verifyDatabase } = require("../src/backup");

test("creates a consistent, integrity-checked SQLite backup", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-backup-"));
  const data = path.join(root, "data");
  const destination = path.join(root, "backups", "orbit-test.sqlite");
  fs.mkdirSync(data, { recursive: true });
  const live = new DatabaseSync(path.join(data, "orbit.sqlite"));
  live.exec("CREATE TABLE sample (id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
  live.prepare("INSERT INTO sample(value) VALUES(?)").run("preserved");
  live.close();

  try {
    const result = createBackup(destination, data);
    assert.equal(result.integrity, "ok");
    assert.ok(result.bytes > 0);
    const copy = new DatabaseSync(destination, { readOnly: true });
    try {
      assert.equal(copy.prepare("SELECT value FROM sample WHERE id=1").get().value, "preserved");
    } finally {
      copy.close();
    }
    assert.equal(verifyDatabase(destination), true);
    assert.throws(() => createBackup(destination, data), /already exists/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("backup CLI reports a helpful error when no database exists", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-backup-cli-"));
  const result = spawnSync(process.execPath, [path.join(__dirname, "../src/backup.js"), "backup", path.join(root, "out.sqlite")], {
    encoding: "utf8",
    env: { ...process.env, ORBIT_DATA_DIR: path.join(root, "missing") }
  });
  try {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /database not found/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("database verification CLI rejects a missing file", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-verify-cli-"));
  const result = spawnSync(process.execPath, [path.join(__dirname, "../src/backup.js"), "verify", path.join(root, "missing.sqlite")], {
    encoding: "utf8"
  });
  try {
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /not found/i);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
