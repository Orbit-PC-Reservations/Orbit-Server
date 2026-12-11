"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");

let child, baseUrl, dataDir, cookie, csrf;

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}
async function api(route, options) {
  options = options || {};
  const headers = Object.assign({ "content-type": "application/json" }, options.headers || {});
  if (cookie) headers.cookie = cookie;
  if (csrf && options.method && options.method !== "GET") headers["x-orbit-csrf"] = csrf;
  const response = await fetch(baseUrl + route, Object.assign({}, options, { headers }));
  const data = await response.json();
  return { response, data };
}

test("ORBIT local admin MVP", async t => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-test-"));
  const port = await freePort();
  baseUrl = "http://127.0.0.1:" + port;
  child = spawn(process.execPath, [path.join(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: Object.assign({}, process.env, {
      ORBIT_HOST: "127.0.0.1",
      ORBIT_PORT: String(port),
      ORBIT_DATA_DIR: dataDir
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stdout.on("data", chunk => { output += chunk.toString(); });
  child.stderr.on("data", chunk => { output += chunk.toString(); });

  let ready = false;
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) break;
    try {
      const response = await fetch(baseUrl + "/health");
      if (response.ok) { ready = true; break; }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  assert.equal(ready, true, "server did not start: " + output);

  await t.test("health endpoint reports Node.js", async () => {
    const r = await fetch(baseUrl + "/health");
    const d = await r.json();
    assert.equal(d.status, "ok");
    assert.equal(d.runtime, "node");
  });

  await t.test("first administrator setup is one-time", async () => {
    const state = await api("/api/setup/status");
    assert.equal(state.data.setupRequired, true);
    const result = await api("/api/setup", {
      method: "POST",
      body: JSON.stringify({ username: "testadmin", password: "a-long-test-password-123" })
    });
    assert.equal(result.response.status, 201);
    cookie = result.response.headers.get("set-cookie").split(";")[0];
    csrf = result.data.csrf;
    const again = await api("/api/setup", {
      method: "POST",
      body: JSON.stringify({ username: "another", password: "another-long-password-123" })
    });
    assert.equal(again.response.status, 409);
  });

  await t.test("computer and user records can be created", async () => {
    const c = await api("/api/computers", { method: "POST", body: JSON.stringify({ name: "TEST-PC", location: "Lab A" }) });
    assert.equal(c.response.status, 201);
    const u = await api("/api/users", { method: "POST", body: JSON.stringify({ username: "student1", displayName: "Test Student" }) });
    assert.equal(u.response.status, 201);
    const computers = await api("/api/computers");
    const users = await api("/api/users");
    assert.equal(computers.data.length, 1);
    assert.equal(users.data.length, 1);
  });

  await t.test("overlapping reservations are rejected", async () => {
    const users = await api("/api/users");
    const computers = await api("/api/computers");
    const other = await api("/api/users", { method: "POST", body: JSON.stringify({ username: "student2", displayName: "Second Student" }) });
    assert.equal(other.response.status, 201);
    const start = new Date(Date.now() + 86400000).toISOString();
    const end = new Date(Date.now() + 90000000).toISOString();
    const first = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId: users.data[0].id, computerId: computers.data[0].id, startsAt: start, endsAt: end }) });
    assert.equal(first.response.status, 201);
    const sameUser = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId: users.data[0].id, startsAt: start, endsAt: end }) });
    assert.equal(sameUser.response.status, 409);
    const sameComputer = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId: other.data.id, computerId: computers.data[0].id, startsAt: start, endsAt: end }) });
    assert.equal(sameComputer.response.status, 409);
  });

  await t.test("session start and end are tracked", async () => {
    const computers = await api("/api/computers");
    const users = await api("/api/users");
    const start = await api("/api/sessions", {
      method: "POST",
      body: JSON.stringify({ computerId: computers.data[0].id, userId: users.data[0].id })
    });
    assert.equal(start.response.status, 201);
    const secondComputer = await api("/api/computers", { method: "POST", body: JSON.stringify({ name: "TEST-PC-2" }) });
    assert.equal(secondComputer.response.status, 201);
    const duplicateUser = await api("/api/sessions", { method: "POST", body: JSON.stringify({ computerId: secondComputer.data.id, userId: users.data[0].id }) });
    assert.equal(duplicateUser.response.status, 409);
    const end = await api("/api/sessions/" + start.data.id + "/end", { method: "POST", body: "{}" });
    assert.equal(end.response.status, 200);
  });

  await t.test("unauthenticated requests are rejected", async () => {
    const response = await fetch(baseUrl + "/api/dashboard");
    assert.equal(response.status, 401);
  });
});

test.after(() => {
  if (child && child.exitCode === null) child.kill();
  if (dataDir) fs.rmSync(dataDir, { recursive: true, force: true });
});
