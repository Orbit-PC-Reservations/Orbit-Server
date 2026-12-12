"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

function quoteSql(value) {
  return "'" + value.replace(/'/g, "''") + "'";
}

function verifyDatabase(filePath) {
  const target = path.resolve(filePath);
  if (!fs.existsSync(target)) throw new Error("Database file not found: " + target);
  const database = new DatabaseSync(target, { readOnly: true });
  try {
    const result = database.prepare("PRAGMA integrity_check").get();
    if (!result || result.integrity_check !== "ok") {
      throw new Error("SQLite integrity check failed: " + (result && result.integrity_check));
    }
    return true;
  } finally {
    database.close();
  }
}

function createBackup(destination, dataDirectoryOverride) {
  const dataDirectory = dataDirectoryOverride || process.env.ORBIT_DATA_DIR || path.resolve(process.cwd(), "data");
  const source = path.join(dataDirectory, "orbit.sqlite");
  const target = path.resolve(destination);

  if (!fs.existsSync(source)) throw new Error("ORBIT database not found: " + source);
  if (path.resolve(source).toLowerCase() === target.toLowerCase()) {
    throw new Error("Backup destination must not be the live database.");
  }
  if (fs.existsSync(target)) throw new Error("Backup destination already exists: " + target);

  fs.mkdirSync(path.dirname(target), { recursive: true });
  const database = new DatabaseSync(source);
  try {
    database.exec("PRAGMA busy_timeout = 10000");
    database.exec("VACUUM INTO " + quoteSql(target));
  } finally {
    database.close();
  }

  verifyDatabase(target);
  return { source, destination: target, bytes: fs.statSync(target).size, integrity: "ok" };
}

if (require.main === module) {
  try {
    const [command, filePath] = process.argv.slice(2);
    if (command === "verify" && filePath) {
      verifyDatabase(filePath);
      process.stdout.write(JSON.stringify({ file: path.resolve(filePath), integrity: "ok" }, null, 2) + "\n");
    } else if (command === "backup" && filePath) {
      const result = createBackup(filePath);
      process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    } else {
      throw new Error("Usage: node src/backup.js backup <destination.sqlite> | verify <database.sqlite>");
    }
  } catch (error) {
    process.stderr.write("ORBIT database operation failed: " + error.message + "\n");
    process.exitCode = 1;
  }
}

module.exports = { createBackup, verifyDatabase };
