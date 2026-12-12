import { test } from "node:test";
import assert from "node:assert/strict";
import { sanitizeSettings, toPublicSettings, ALLOWED_SETTINGS_FIELDS } from "../src/lib/settings.ts";
import { FailureRateLimiter } from "../src/lib/rateLimit.ts";
import { getSslConfig } from "../src/db/db.ts";

test("keeps allow-listed fields and drops unknown ones", () => {
  const { data, errors } = sanitizeSettings(
    { projectTitle: "Novel", theme: "dark", id: "evil", setupUpdateCount: 99, lastVisitIp: "1.2.3.4", foo: 1 },
    { allowPasscode: true }
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(data, { projectTitle: "Novel", theme: "dark" });
});

test("passcode is only accepted when allowed", () => {
  assert.deepEqual(sanitizeSettings({ passcode: "1111" }, { allowPasscode: true }).data, { passcode: "1111" });
  assert.deepEqual(sanitizeSettings({ passcode: "1111" }, { allowPasscode: false }).data, {});
});

test("reports wrongly typed values", () => {
  const { errors } = sanitizeSettings(
    { theme: "neon", projectGoal: -5, goalsEnabled: "yes", activityThresholds: ["a"], deadline: "tomorrow" },
    { allowPasscode: true }
  );
  assert.equal(errors.length, 5);
});

test("accepts a full exported settings object", () => {
  const exported = {
    id: "global", personAName: "Aaron", personBName: "Electra", personAColor: "#ff4d8d",
    personBColor: "#7c3aed", teamColor: "#2b1720", goalsEnabled: true, individualGoalsEnabled: false,
    personAWeeklyGoal: 3500, personBWeeklyGoal: 3500, activityThresholds: [250, 750, 1500],
    defaultChartView: "daily", defaultGridView: "team", isSetupComplete: true, projectTitle: "My Novel",
    metric: "words", projectGoal: 50000, deadline: "2026-12-31", startDate: "2026-01-01",
    setupUpdateCount: 3, updatedAt: "2026-01-01T00:00:00.000Z", lastModifiedBy: "A Writer", theme: "light",
    lastVisitIp: null, lastVisitTime: null, lastVisitDevice: null,
  };
  const { data, errors } = sanitizeSettings(exported, { allowPasscode: false });
  assert.deepEqual(errors, []);
  assert.equal(Object.keys(data).length, ALLOWED_SETTINGS_FIELDS.length - 1);
});

test("non-object settings are rejected, missing settings are fine", () => {
  assert.deepEqual(sanitizeSettings(undefined, { allowPasscode: false }), { data: {}, errors: [] });
  assert.equal(sanitizeSettings("x", { allowPasscode: false }).errors.length, 1);
});

test("public settings hide passcode and last-visit metadata", () => {
  const pub = toPublicSettings({ theme: "dark", passcode: "1", lastVisitIp: "ip", lastVisitDevice: "d", lastVisitTime: "t" });
  assert.deepEqual(pub, { theme: "dark" });
});

test("rate limiter blocks after max failures and resets after the window", () => {
  let now = 0;
  const limiter = new FailureRateLimiter({ maxFailures: 3, windowMs: 1000, now: () => now });
  limiter.recordFailure("a");
  limiter.recordFailure("a");
  assert.equal(limiter.retryAfterSeconds("a"), 0);
  limiter.recordFailure("a");
  assert.ok(limiter.retryAfterSeconds("a") > 0);
  assert.equal(limiter.retryAfterSeconds("b"), 0);
  now = 1000;
  assert.equal(limiter.retryAfterSeconds("a"), 0);
  limiter.recordFailure("a");
  limiter.reset("a");
  assert.equal(limiter.retryAfterSeconds("a"), 0);
});

test("TLS certificates are verified for remote databases", () => {
  assert.deepEqual(getSslConfig("postgresql://u:p@ep-x.neon.tech/db?sslmode=require"), { rejectUnauthorized: true });
  assert.deepEqual(getSslConfig("postgresql://u:p@db.example.com/db"), { rejectUnauthorized: true });
  assert.equal(getSslConfig("postgresql://postgres:postgres@localhost:5432/postgres"), false);
  assert.equal(getSslConfig("postgresql://u:p@db.example.com/db?sslmode=disable"), false);
});
