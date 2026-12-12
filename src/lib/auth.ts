import jwt from "jsonwebtoken";
import { randomBytes } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

export const COOKIE_NAME = "clean_writer_session";

/** Default shared passcode, used when neither the PASSCODE env var nor the DB passcode is set. */
export const DEFAULT_PASSCODE = "5947";

/** Minimum length for SESSION_SECRET in deployed environments. */
export const MIN_SECRET_LENGTH = 32;

let devSecret: string | null = null;

/** True when running on Vercel or with NODE_ENV=production (i.e. anywhere reachable by others). */
export function isDeployedEnvironment(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.VERCEL || env.VERCEL_ENV) || env.NODE_ENV === "production";
}

/**
 * Returns the secret used to sign session JWTs.
 *
 * Deployed environments must set a strong SESSION_SECRET; there is no fallback to the
 * passcode or a hard-coded string. Local development gets a random per-process secret
 * (sessions simply reset when the dev server restarts).
 */
export function getSessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  const secret = env.SESSION_SECRET?.trim();
  if (isDeployedEnvironment(env)) {
    if (!secret || secret.length < MIN_SECRET_LENGTH) {
      throw new Error(
        `SESSION_SECRET must be set to at least ${MIN_SECRET_LENGTH} characters in deployed environments`
      );
    }
    return secret;
  }
  if (secret) return secret;
  if (!devSecret) {
    devSecret = randomBytes(32).toString("hex");
    console.warn("[auth] SESSION_SECRET not set; using a random development-only secret.");
  }
  return devSecret;
}

export function getAppPasscode(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.PASSCODE ?? "").toString().trim().replace(/^["']|["']$/g, "");
  return raw || DEFAULT_PASSCODE;
}

export function createSessionToken(payload: object = { authorized: true }): string {
  return jwt.sign(payload, getSessionSecret(), { expiresIn: "30d", algorithm: "HS256" });
}

export function verifySessionToken(token: string): { authorized: boolean; bypass?: boolean } | null {
  try {
    return jwt.verify(token, getSessionSecret(), { algorithms: ["HS256"] }) as {
      authorized: boolean;
      bypass?: boolean;
    };
  } catch {
    return null;
  }
}

/** Reads the session token from the HttpOnly session cookie. */
export function getSessionCookie(req: VercelRequest): string | undefined {
  const cookieHeader = req.headers?.cookie;
  if (!cookieHeader) return undefined;

  const cookieString = Array.isArray(cookieHeader) ? cookieHeader.join("; ") : cookieHeader;
  if (typeof cookieString !== "string") return undefined;

  for (const part of cookieString.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      return value || undefined;
    }
  }
  return undefined;
}

export function isAuthenticated(req: VercelRequest): boolean {
  const token = getSessionCookie(req);
  if (!token) return false;
  const payload = verifySessionToken(token);
  return payload?.authorized === true;
}

export function setCookieHeader(token: string): string {
  const maxAge = 30 * 24 * 60 * 60; // 30 days in seconds
  return `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}; Path=/`;
}

export function clearCookieHeader(): string {
  return `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Max-Age=0; Path=/`;
}

/**
 * Rejects mutating requests that are not JSON. Combined with SameSite=Lax cookies this blocks
 * cross-site form posts (which can only send form/text content types). Returns true if the
 * request may proceed; otherwise it has already sent a 415 response.
 */
export function requireJson(req: VercelRequest, res: VercelResponse): boolean {
  const contentType = req.headers?.["content-type"];
  const value = Array.isArray(contentType) ? contentType[0] : contentType;
  if (typeof value === "string" && value.toLowerCase().split(";")[0].trim() === "application/json") {
    return true;
  }
  res.status(415).json({ error: "Content-Type must be application/json" });
  return false;
}

export function getClientIp(req: VercelRequest): string {
  const forwardedHeader = req.headers?.["x-forwarded-for"];
  const forwardedIp = Array.isArray(forwardedHeader) ? forwardedHeader[0] : forwardedHeader;
  const rawIp = (forwardedIp || req.socket?.remoteAddress || "").toString();
  return rawIp ? rawIp.split(",")[0].trim() : "";
}
