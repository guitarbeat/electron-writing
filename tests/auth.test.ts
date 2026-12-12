import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import jwt from "jsonwebtoken";
import {
  COOKIE_NAME,
  DEFAULT_PASSCODE,
  createSessionToken,
  verifySessionToken,
  getSessionSecret,
  getAppPasscode,
  getSessionCookie,
  isAuthenticated,
  setCookieHeader,
  clearCookieHeader,
} from "../src/lib/auth.ts";
import { mockRequest } from "./helpers.ts";

const SECRET = "test-secret-that-is-long-enough-1234567890";

beforeEach(() => {
  process.env.SESSION_SECRET = SECRET;
  delete process.env.VERCEL;
  delete process.env.VERCEL_ENV;
  delete process.env.PASSCODE;
});

test("signs and verifies a session token", () => {
  const token = createSessionToken({ authorized: true });
  assert.equal(verifySessionToken(token)?.authorized, true);
});

test("rejects tokens signed with another secret", () => {
  const forged = jwt.sign({ authorized: true }, "clean_writer_fallback_secret_12345");
  assert.equal(verifySessionToken(forged), null);
});

test("rejects tokens signed with the passcode", () => {
  const forged = jwt.sign({ authorized: true }, DEFAULT_PASSCODE);
  assert.equal(verifySessionToken(forged), null);
});

test("rejects unsigned (alg: none) tokens", () => {
  const unsigned = jwt.sign({ authorized: true }, "", { algorithm: "none" } as any);
  assert.equal(verifySessionToken(unsigned), null);
});

test("rejects expired tokens", () => {
  const expired = jwt.sign({ authorized: true, exp: Math.floor(Date.now() / 1000) - 10 }, SECRET);
  assert.equal(verifySessionToken(expired), null);
});

test("deployed environments fail closed without a strong SESSION_SECRET", () => {
  assert.throws(() => getSessionSecret({ VERCEL: "1" } as NodeJS.ProcessEnv), /SESSION_SECRET/);
  assert.throws(() => getSessionSecret({ NODE_ENV: "production", SESSION_SECRET: "short" } as NodeJS.ProcessEnv), /SESSION_SECRET/);
  assert.throws(() => getSessionSecret({ VERCEL: "1", PASSCODE: "5947" } as NodeJS.ProcessEnv), /SESSION_SECRET/);
  assert.equal(getSessionSecret({ VERCEL: "1", SESSION_SECRET: SECRET } as NodeJS.ProcessEnv), SECRET);
});

test("local development gets a random secret that is never the passcode", () => {
  const env = { PASSCODE: "1234" } as NodeJS.ProcessEnv;
  const secret = getSessionSecret(env);
  assert.ok(secret.length >= 32);
  assert.notEqual(secret, "1234");
  assert.notEqual(secret, "clean_writer_fallback_secret_12345");
  assert.equal(getSessionSecret(env), secret, "stable within a process");
});

test("token creation throws (no session) when deployed without a secret", () => {
  delete process.env.SESSION_SECRET;
  process.env.VERCEL = "1";
  assert.throws(() => createSessionToken());
  assert.equal(verifySessionToken("anything"), null);
});

test("passcode defaults to 5947 and trims quotes", () => {
  assert.equal(getAppPasscode({} as NodeJS.ProcessEnv), "5947");
  assert.equal(getAppPasscode({ PASSCODE: ' "2468" ' } as NodeJS.ProcessEnv), "2468");
});

test("reads the session only from the cookie, not a Bearer header", () => {
  const token = createSessionToken();
  const viaCookie = mockRequest({ headers: { cookie: `other=1; ${COOKIE_NAME}=${token}` } });
  assert.equal(getSessionCookie(viaCookie), token);
  assert.equal(isAuthenticated(viaCookie), true);

  const viaBearer = mockRequest({ headers: { authorization: `Bearer ${token}` } });
  assert.equal(isAuthenticated(viaBearer), false);
});

test("cookies are HttpOnly, Secure and SameSite=Lax", () => {
  for (const header of [setCookieHeader("abc"), clearCookieHeader()]) {
    assert.match(header, /HttpOnly/);
    assert.match(header, /Secure/);
    assert.match(header, /SameSite=Lax/);
    assert.doesNotMatch(header, /SameSite=None/);
  }
});
