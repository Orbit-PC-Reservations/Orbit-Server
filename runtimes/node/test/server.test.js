"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const vm = require("node:vm");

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

test("admin dashboard inline scripts parse as JavaScript", () => {
  const html = fs.readFileSync(path.join(__dirname, "../public/index.html"), "utf8");
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length > 0, "dashboard should contain an inline script");
  for (const script of scripts) new vm.Script(script[1], { filename: "admin-dashboard.js" });
});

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


  await t.test("locations and rooms organize computers", async () => {
    const location = await api("/api/locations", { method: "POST", body: JSON.stringify({ name: "Central Library", address: "10 Main Street", openingTime: "08:00", closingTime: "20:00" }) });
    assert.equal(location.response.status, 201);
    const room = await api("/api/rooms", { method: "POST", body: JSON.stringify({ locationId: location.data.id, name: "Computer Lab A", description: "Public workstations" }) });
    assert.equal(room.response.status, 201);
    const computer = await api("/api/computers", { method: "POST", body: JSON.stringify({ name: "LAB-PC-01", roomId: room.data.id, status: "online" }) });
    assert.equal(computer.response.status, 201);
    const listed = await api("/api/computers");
    const assigned = listed.data.find(c => c.id === computer.data.id);
    assert.equal(assigned.room_name, "Computer Lab A");
    assert.equal(assigned.location_name, "Central Library");
    const duplicate = await api("/api/rooms", { method: "POST", body: JSON.stringify({ locationId: location.data.id, name: "Computer Lab A" }) });
    assert.equal(duplicate.response.status, 409);
    const blockedDelete = await api("/api/rooms/" + room.data.id, { method: "DELETE", body: "{}" });
    assert.equal(blockedDelete.response.status, 409);
  });


  await t.test("user policies suspend access and enforce booking quotas", async () => {
    const users = await api("/api/users");
    const userId = users.data[0].id;
    const policy = await api("/api/users/" + userId + "/policy", { method: "PATCH", body: JSON.stringify({ suspended: true, suspensionReason: "Policy test", maxBookingsPerDay: 2, maxSessionMinutes: 45 }) });
    assert.equal(policy.response.status, 200);
    const start = new Date(Date.now() + 10 * 86400000).toISOString();
    const end = new Date(Date.now() + 10 * 86400000 + 3600000).toISOString();
    const blocked = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId, startsAt: start, endsAt: end }) });
    assert.equal(blocked.response.status, 403);
    const listed = await api("/api/users");
    assert.equal(listed.data.find(u => u.id === userId).suspended, 1);
    const resumed = await api("/api/users/" + userId + "/policy", { method: "PATCH", body: JSON.stringify({ suspended: false }) });
    assert.equal(resumed.response.status, 200);
    const booking = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId, startsAt: start, endsAt: end }) });
    assert.equal(booking.response.status, 201);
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
    const sessionRows = await api("/api/sessions");
    assert.ok(sessionRows.data.find(s => s.id === start.data.id).expires_at);
    const secondComputer = await api("/api/computers", { method: "POST", body: JSON.stringify({ name: "TEST-PC-2" }) });
    assert.equal(secondComputer.response.status, 201);
    const duplicateUser = await api("/api/sessions", { method: "POST", body: JSON.stringify({ computerId: secondComputer.data.id, userId: users.data[0].id }) });
    assert.equal(duplicateUser.response.status, 409);
    const end = await api("/api/sessions/" + start.data.id + "/end", { method: "POST", body: "{}" });
    assert.equal(end.response.status, 200);
  });


  await t.test("reservations support check-in and no-show tracking", async () => {
    const users = await api("/api/users");
    const checkedStart = new Date(Date.now() - 60 * 1000).toISOString();
    const checkedEnd = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    const checked = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId: users.data[0].id, startsAt: checkedStart, endsAt: checkedEnd }) });
    assert.equal(checked.response.status, 201);
    const checkIn = await api("/api/reservations/" + checked.data.id + "/check-in", { method: "POST", body: "{}" });
    assert.equal(checkIn.response.status, 200);
    const duplicateCheckIn = await api("/api/reservations/" + checked.data.id + "/check-in", { method: "POST", body: "{}" });
    assert.equal(duplicateCheckIn.response.status, 409);
    const noShowUser = await api("/api/users", { method: "POST", body: JSON.stringify({ username: "noshow-user", displayName: "No Show User" }) });
    assert.equal(noShowUser.response.status, 201);
    const noShow = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId: noShowUser.data.id, startsAt: new Date(Date.now() - 60 * 60 * 1000).toISOString(), endsAt: new Date(Date.now() - 20 * 60 * 1000).toISOString() }) });
    assert.equal(noShow.response.status, 201);
    const markNoShow = await api("/api/reservations/" + noShow.data.id + "/no-show", { method: "POST", body: "{}" });
    assert.equal(markNoShow.response.status, 200);
    const lateCheckIn = await api("/api/reservations/" + noShow.data.id + "/check-in", { method: "POST", body: "{}" });
    assert.equal(lateCheckIn.response.status, 409);
    const rows = await api("/api/reservations");
    const checkedRow = rows.data.find(row => row.id === checked.data.id);
    const noShowRow = rows.data.find(row => row.id === noShow.data.id);
    assert.ok(checkedRow.checked_in_at);
    assert.ok(noShowRow.no_show_at);
  });

  await t.test("guest passes allow public bookings without admin sign-in", async () => {
    const pass = await api("/api/guest-passes", { method: "POST", body: JSON.stringify({ guestName: "Guest Tester", expiresInHours: 24, maxBookings: 1 }) });
    assert.equal(pass.response.status, 201);
    assert.equal(typeof pass.data.code, "string");
    const computer = await api("/api/computers", { method: "POST", body: JSON.stringify({ name: "GUEST-PC", status: "online", location: "Lobby" }) });
    assert.equal(computer.response.status, 201);
    const startsAt = new Date(Date.now() + 2 * 86400000).toISOString();
    const endsAt = new Date(Date.now() + 2 * 86400000 + 3600000).toISOString();
    const booking = await fetch(baseUrl + "/api/guest/reservations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: pass.data.code, guestName: "Guest Tester", computerId: computer.data.id, startsAt, endsAt }) });
    assert.equal(booking.status, 201);
    const result = await booking.json();
    assert.equal(result.computer.name, "GUEST-PC");
    const nextStart = new Date(Date.now() + 3 * 86400000).toISOString();
    const nextEnd = new Date(Date.now() + 3 * 86400000 + 3600000).toISOString();
    const reused = await fetch(baseUrl + "/api/guest/reservations", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: pass.data.code, guestName: "Guest Tester", computerId: computer.data.id, startsAt: nextStart, endsAt: nextEnd }) });
    assert.equal(reused.status, 409);
    const passes = await api("/api/guest-passes");
    assert.equal(passes.data.length, 1);
    assert.equal(passes.data[0].bookings_count, 1);
  });


  await t.test("waitlist entries are promoted when a reservation is cancelled", async () => {
    const users = await api("/api/users");
    const computers = await api("/api/computers");
    const available = computers.data.find(c => c.status === "online");
    assert.ok(available, "an online computer is required");
    const startsAt = new Date(Date.now() + 5 * 86400000).toISOString();
    const endsAt = new Date(Date.now() + 5 * 86400000 + 3600000).toISOString();
    const blocker = await api("/api/reservations", { method: "POST", body: JSON.stringify({ userId: users.data[0].id, computerId: available.id, startsAt, endsAt }) });
    assert.equal(blocker.response.status, 201);
    const queued = await api("/api/queue", { method: "POST", body: JSON.stringify({ userId: users.data[1].id, computerId: available.id, startsAt, endsAt }) });
    assert.equal(queued.response.status, 201);
    assert.equal(queued.data.status, "waiting");
    const queueBefore = await api("/api/queue");
    assert.equal(queueBefore.data.find(q => q.id === queued.data.id).status, "waiting");
    const cancelled = await api("/api/reservations/" + blocker.data.id, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) });
    assert.equal(cancelled.response.status, 200);
    const queueAfter = await api("/api/queue");
    const promoted = queueAfter.data.find(q => q.id === queued.data.id);
    assert.equal(promoted.status, "promoted");
    assert.ok(promoted.reservation_id);
  });

  await t.test("Windows workstation enrollment, user login, and session lifecycle", async () => {
    const computers = await api("/api/computers");
    const computer = computers.data.find(c => c.name === "TEST-PC");
    assert.ok(computer);
    const pairing = await api("/api/computers/" + computer.id + "/pairing-code", { method: "POST", body: "{}" });
    assert.equal(pairing.response.status, 201);
    assert.equal(typeof pairing.data.code, "string");

    const enroll = await fetch(baseUrl + "/api/device/enroll", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: pairing.data.code })
    });
    assert.equal(enroll.status, 201);
    const device = await enroll.json();
    assert.equal(typeof device.deviceToken, "string");
    const pairedComputers = await api("/api/computers");
    const pairedComputer = pairedComputers.data.find(c => c.id === computer.id);
    assert.equal(pairedComputer.device_id, device.deviceId);
    assert.equal(pairedComputer.device_active, 1);
    const reusedCode = await fetch(baseUrl + "/api/device/enroll", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: pairing.data.code })
    });
    assert.equal(reusedCode.status, 403);

    const deviceHeaders = {
      "content-type": "application/json",
      authorization: "Bearer " + device.deviceToken,
      "x-orbit-device": String(device.deviceId)
    };
    const heartbeat = await fetch(baseUrl + "/api/device/heartbeat", { method: "POST", headers: deviceHeaders, body: JSON.stringify({ clientVersion: "test" }) });
    assert.equal(heartbeat.status, 200);
    assert.equal((await heartbeat.json()).status, "online");
    const noSession = await fetch(baseUrl + "/api/device/session", { headers: deviceHeaders });
    assert.equal((await noSession.json()).session, null);

    const createdUser = await api("/api/users", {
      method: "POST", body: JSON.stringify({ username: "device-user", displayName: "Device User" })
    });
    assert.equal(createdUser.response.status, 201);
    const user = { id: createdUser.data.id, username: "device-user" };
    const setPassword = await api("/api/users/" + user.id + "/credentials", {
      method: "POST", body: JSON.stringify({ password: "student-password-123" })
    });
    assert.equal(setPassword.response.status, 200);
    const login = await fetch(baseUrl + "/api/device/user/login", {
      method: "POST", headers: deviceHeaders,
      body: JSON.stringify({ username: "device-user", password: "student-password-123" })
    });
    assert.equal(login.status, 200);
    const loginData = await login.json();
    assert.equal(loginData.user.username, "device-user");
    assert.equal(typeof loginData.userToken, "string");
    for (let attempt = 0; attempt < 5; attempt++) {
      const badLogin = await fetch(baseUrl + "/api/device/user/login", {
        method: "POST", headers: deviceHeaders,
        body: JSON.stringify({ username: "unknown-user", password: "incorrect-password" })
      });
      assert.equal(badLogin.status, 401);
    }
    const throttled = await fetch(baseUrl + "/api/device/user/login", {
      method: "POST", headers: deviceHeaders,
      body: JSON.stringify({ username: "unknown-user", password: "incorrect-password" })
    });
    assert.equal(throttled.status, 429);

    const startsAt = new Date(Date.now() - 2 * 60 * 1000).toISOString();
    const endsAt = new Date(Date.now() + 45 * 60 * 1000).toISOString();
    const reservation = await api("/api/reservations", {
      method: "POST",
      body: JSON.stringify({ userId: user.id, computerId: computer.id, startsAt, endsAt })
    });
    assert.equal(reservation.response.status, 201);
    const sessionHeaders = { ...deviceHeaders, "x-orbit-user-session": loginData.userToken };
    const markMaintenance = await api("/api/computers/" + computer.id, {
      method: "PATCH", body: JSON.stringify({ status: "maintenance" })
    });
    assert.equal(markMaintenance.response.status, 200);
    const blockedStart = await fetch(baseUrl + "/api/device/session/start", {
      method: "POST", headers: sessionHeaders,
      body: JSON.stringify({ reservationId: reservation.data.id })
    });
    assert.equal(blockedStart.status, 409);
    const restoreComputer = await api("/api/computers/" + computer.id, {
      method: "PATCH", body: JSON.stringify({ status: "online" })
    });
    assert.equal(restoreComputer.response.status, 200);
    const start = await fetch(baseUrl + "/api/device/session/start", {
      method: "POST", headers: sessionHeaders,
      body: JSON.stringify({ reservationId: reservation.data.id })
    });
    assert.equal(start.status, 201);
    const started = await start.json();
    assert.equal(started.user.username, "device-user");
    assert.ok(started.expiresAt);
    const current = await fetch(baseUrl + "/api/device/session", { headers: deviceHeaders });
    assert.equal((await current.json()).session.id, started.sessionId);
    const suspendUser = await api("/api/users/" + user.id + "/policy", {
      method: "PATCH", body: JSON.stringify({ suspended: true, suspensionReason: "Session enforcement test" })
    });
    assert.equal(suspendUser.response.status, 200);
    const afterSuspend = await fetch(baseUrl + "/api/device/session", { headers: deviceHeaders });
    assert.equal((await afterSuspend.json()).session, null);
    const endedSessions = await api("/api/sessions");
    assert.equal(endedSessions.data.find(session => session.id === started.sessionId).status, "ended");
    const restoreUser = await api("/api/users/" + user.id + "/policy", {
      method: "PATCH", body: JSON.stringify({ suspended: false })
    });
    assert.equal(restoreUser.response.status, 200);
    const end = await fetch(baseUrl + "/api/device/session/end", {
      method: "POST", headers: deviceHeaders, body: JSON.stringify({ reason: "test" })
    });
    assert.equal(end.status, 200);
    const afterEnd = await fetch(baseUrl + "/api/device/session", { headers: deviceHeaders });
    assert.equal((await afterEnd.json()).session, null);
    const revoked = await api("/api/devices/" + device.deviceId + "/revoke", { method: "POST", body: "{}" });
    assert.equal(revoked.response.status, 200);
    const afterRevoke = await api("/api/computers");
    assert.equal(afterRevoke.data.find(c => c.id === computer.id).device_active, 0);
    const revokedHeartbeat = await fetch(baseUrl + "/api/device/heartbeat", { method: "POST", headers: deviceHeaders, body: "{}" });
    assert.equal(revokedHeartbeat.status, 401);
    const pairingAgain = await api("/api/computers/" + computer.id + "/pairing-code", { method: "POST", body: "{}" });
    const enrollAgain = await fetch(baseUrl + "/api/device/enroll", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: pairingAgain.data.code })
    });
    assert.equal(enrollAgain.status, 201);
    const replacement = await enrollAgain.json();
    assert.equal(replacement.deviceId, device.deviceId);
    assert.notEqual(replacement.deviceToken, device.deviceToken);
    const replacementHeaders = { ...deviceHeaders, authorization: "Bearer " + replacement.deviceToken };
    const replacementHeartbeat = await fetch(baseUrl + "/api/device/heartbeat", { method: "POST", headers: replacementHeaders, body: "{}" });
    assert.equal(replacementHeartbeat.status, 200);
    const oldHeartbeat = await fetch(baseUrl + "/api/device/heartbeat", { method: "POST", headers: deviceHeaders, body: "{}" });
    assert.equal(oldHeartbeat.status, 401);
  });

  await t.test("admin report exports provide reservation, session, and activity CSV files", async () => {
    const range = "?from=2020-01-01&to=2035-01-01";
    const reservations = await fetch(baseUrl + "/api/reports/reservations.csv" + range, { headers: { cookie } });
    assert.equal(reservations.status, 200);
    assert.match(reservations.headers.get("content-type"), /text\/csv/);
    const reservationCsv = await reservations.text();
    assert.match(reservationCsv, /"reservation_id","username"/);
    assert.match(reservationCsv, /student1/);

    const sessions = await fetch(baseUrl + "/api/reports/sessions.csv" + range, { headers: { cookie } });
    assert.equal(sessions.status, 200);
    assert.match(await sessions.text(), /"session_id","username"/);

    const activity = await fetch(baseUrl + "/api/reports/activity.csv" + range, { headers: { cookie } });
    assert.equal(activity.status, 200);
    assert.match(await activity.text(), /"event_id","administrator","action"/);

    const invalid = await api("/api/reports/reservations.csv?from=not-a-date");
    assert.equal(invalid.response.status, 400);
  });

  await t.test("unauthenticated requests are rejected", async () => {
    const response = await fetch(baseUrl + "/api/dashboard");
    assert.equal(response.status, 401);
  });
});

test("server requires a PFX password when a PFX file is configured", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-pfx-guard-"));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: Object.assign({}, process.env, {
      ORBIT_HOST: "0.0.0.0",
      ORBIT_PORT: String(port),
      ORBIT_DATA_DIR: temp,
      ORBIT_TLS_PFX_FILE: path.join(temp, "server.pfx"),
      ORBIT_TLS_PFX_PASSWORD: ""
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stderr.on("data", chunk => { output += chunk.toString(); });
  const exitCode = await new Promise(resolve => child.once("exit", resolve));
  assert.notEqual(exitCode, 0);
  assert.match(output, /Set both ORBIT_TLS_PFX_FILE and ORBIT_TLS_PFX_PASSWORD/);
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test("server refuses remote binding without TLS", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "orbit-tls-guard-"));
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(__dirname, "../src/server.js")], {
    cwd: path.resolve(__dirname, ".."),
    env: Object.assign({}, process.env, {
      ORBIT_HOST: "0.0.0.0",
      ORBIT_PORT: String(port),
      ORBIT_DATA_DIR: temp,
      ORBIT_TLS_KEY_FILE: "",
      ORBIT_TLS_CERT_FILE: ""
    }),
    stdio: ["ignore", "pipe", "pipe"]
  });
  let output = "";
  child.stderr.on("data", chunk => { output += chunk.toString(); });
  const exitCode = await new Promise(resolve => child.once("exit", resolve));
  assert.notEqual(exitCode, 0);
  assert.match(output, /Remote network binding requires/);
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test.after(async () => {
  // On Windows, deleting the SQLite test directory before the child process
  // exits can fail with EPERM because the database file is still open.
  if (child && child.exitCode === null) {
    const exited = new Promise(resolve => child.once("exit", resolve));
    child.kill();
    await exited;
  }
  if (dataDir) {
    fs.rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
