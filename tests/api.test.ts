import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

// No database in unit tests: every DB call fails, which exercises the error paths.
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;
delete process.env.VERCEL;
delete process.env.VERCEL_ENV;
process.env.SESSION_SECRET = "test-secret-that-is-long-enough-1234567890";
// Handlers log DB failures; keep test output readable.
console.warn = () => {};
console.error = () => {};

const { COOKIE_NAME, createSessionToken } = await import("../src/lib/auth.ts");
const entries = (await import("../api/entries/index.ts")).default;
const entryById = (await import("../api/entries/[id].ts")).default;
const settingsApi = (await import("../api/settings/index.ts")).default;
const importApi = (await import("../api/import.ts")).default;
const session = (await import("../api/session/index.ts")).default;
const recent = (await import("../api/session/recent.ts")).default;
const bypass = (await import("../api/session/bypass.ts")).default;
const helper = (await import("../api/passcode/helper.ts")).default;
const { call } = await import("./helpers.ts");

const json = { "content-type": "application/json" };
const authCookie = () => ({ cookie: `${COOKIE_NAME}=${createSessionToken()}` });
let ipCounter = 0;
const freshIp = () => ({ "x-forwarded-for": `10.0.0.${++ipCounter}` });

beforeEach(() => {
  delete process.env.PASSCODE;
});

test("GET /api/entries requires a session", async () => {
  const res = await call(entries, { method: "GET" });
  assert.equal(res.statusCode, 401);
});

test("GET /api/entries returns 500 (not 200 []) when the database fails", async () => {
  const res = await call(entries, { method: "GET", headers: authCookie() });
  assert.equal(res.statusCode, 500);
  assert.ok(!Array.isArray(res.body));
});

test("POST /api/entries rejects non-JSON bodies", async () => {
  const res = await call(entries, {
    method: "POST",
    headers: { ...authCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: "date=2026-01-01",
  });
  assert.equal(res.statusCode, 415);
});

test("PATCH /api/entries/:id rejects non-JSON bodies", async () => {
  const res = await call(entryById, {
    method: "PATCH",
    headers: { ...authCookie(), "content-type": "text/plain" },
    query: { id: "2026-01-01" },
  });
  assert.equal(res.statusCode, 415);
});

test("PATCH /api/settings requires a session, even for theme-only changes", async () => {
  const res = await call(settingsApi, { method: "PATCH", headers: json, body: { theme: "dark", lastModifiedBy: "x" } });
  assert.equal(res.statusCode, 401);
});

test("PATCH /api/settings validates JSON and field types", async () => {
  const form = await call(settingsApi, { method: "PATCH", headers: { ...authCookie(), "content-type": "text/plain" }, body: "x" });
  assert.equal(form.statusCode, 415);
  const bad = await call(settingsApi, { method: "PATCH", headers: { ...authCookie(), ...json }, body: { theme: "neon" } });
  assert.equal(bad.statusCode, 400);
  const badAuthor = await call(settingsApi, { method: "PATCH", headers: { ...authCookie(), ...json }, body: { lastModifiedBy: 5 } });
  assert.equal(badAuthor.statusCode, 400);
});

test("PATCH /api/settings returns 500 when the database fails", async () => {
  const res = await call(settingsApi, { method: "PATCH", headers: { ...authCookie(), ...json }, body: { theme: "dark" } });
  assert.equal(res.statusCode, 500);
});

test("GET /api/settings hides private fields without a session", async () => {
  const res = await call(settingsApi, { method: "GET" });
  assert.equal(res.statusCode, 200);
  for (const field of ["passcode", "lastVisitIp", "lastVisitDevice", "lastVisitTime"]) {
    assert.ok(!(field in res.body), `${field} should be hidden`);
  }
  assert.ok("theme" in res.body);
});

test("POST /api/import requires a session and JSON", async () => {
  assert.equal((await call(importApi, { method: "POST", headers: json, body: {} })).statusCode, 401);
  const form = await call(importApi, {
    method: "POST",
    headers: { ...authCookie(), "content-type": "application/x-www-form-urlencoded" },
    body: "mode=replace",
  });
  assert.equal(form.statusCode, 415);
});

test("POST /api/import validates mode, entries and settings", async () => {
  const headers = { ...authCookie(), ...json };
  assert.equal((await call(importApi, { method: "POST", headers, body: { mode: "nuke" } })).statusCode, 400);
  assert.equal((await call(importApi, { method: "POST", headers, body: { entries: "x" } })).statusCode, 400);
  assert.equal((await call(importApi, { method: "POST", headers, body: { settings: { theme: 7 } } })).statusCode, 400);
});

test("POST /api/import returns 500 when the database fails", async () => {
  const res = await call(importApi, {
    method: "POST",
    headers: { ...authCookie(), ...json },
    body: { mode: "merge", entries: [], settings: { theme: "dark", passcode: "0000" } },
  });
  assert.equal(res.statusCode, 500);
});

test("POST /api/session sets an HttpOnly Lax cookie and does not return the token", async () => {
  const res = await call(session, { method: "POST", headers: { ...json, ...freshIp() }, body: { passcode: "5947" } });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["set-cookie"], /HttpOnly/);
  assert.match(res.headers["set-cookie"], /SameSite=Lax/);
  assert.equal(res.body.token, undefined);
});

test("POST /api/session uses the PASSCODE env var when set", async () => {
  process.env.PASSCODE = "2468";
  const ip = freshIp();
  assert.equal((await call(session, { method: "POST", headers: { ...json, ...ip }, body: { passcode: "5947" } })).statusCode, 401);
  assert.equal((await call(session, { method: "POST", headers: { ...json, ...ip }, body: { passcode: "2468" } })).statusCode, 200);
});

test("POST /api/session rejects non-JSON logins", async () => {
  const res = await call(session, { method: "POST", headers: { "content-type": "text/plain", ...freshIp() }, body: "5947" });
  assert.equal(res.statusCode, 415);
});

test("easter egg: 3 wrong tries, then the hint passcode still logs in", async () => {
  const headers = { ...json, ...freshIp() };
  for (let i = 0; i < 3; i++) {
    assert.equal((await call(session, { method: "POST", headers, body: { passcode: "0000" } })).statusCode, 401);
  }
  const hint = await call(helper, { method: "GET" });
  assert.equal(hint.body.hint, "5947");
  const res = await call(session, { method: "POST", headers, body: { passcode: hint.body.hint } });
  assert.equal(res.statusCode, 200);
});

test("easter egg: /api/session/bypass still lets you in after 3 attempts", async () => {
  assert.equal((await call(bypass, { method: "POST", headers: json, body: { attempts: 2 } })).statusCode, 403);
  const res = await call(bypass, { method: "POST", headers: json, body: { attempts: 3 } });
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["set-cookie"], /SameSite=Lax/);
});

test("passcode attempts are rate limited per client", async () => {
  const headers = { ...json, ...freshIp() };
  for (let i = 0; i < 10; i++) {
    await call(session, { method: "POST", headers, body: { passcode: "0000" } });
  }
  const blocked = await call(session, { method: "POST", headers, body: { passcode: "5947" } });
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers["retry-after"]) > 0);
  const other = await call(session, { method: "POST", headers: { ...json, ...freshIp() }, body: { passcode: "5947" } });
  assert.equal(other.statusCode, 200);
});

test("GET /api/session/recent returns 500 when the database fails", async () => {
  const res = await call(recent, { method: "GET" });
  assert.equal(res.statusCode, 500);
});
