import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../src/db/db.js";
import { settings } from "../../src/db/schema.js";
import { eq } from "drizzle-orm";
import {
  getAppPasscode,
  createSessionToken,
  setCookieHeader,
  clearCookieHeader,
  requireJson,
  getClientIp,
} from "../../src/lib/auth.js";
import { passcodeLimiter } from "../../src/lib/rateLimit.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // POST - Create session (login)
  if (req.method === "POST") {
    if (!requireJson(req, res)) return;

    const clientIp = getClientIp(req);
    const limiterKey = clientIp || "unknown";
    const retryAfter = passcodeLimiter.retryAfterSeconds(limiterKey);
    if (retryAfter > 0) {
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: "Too many attempts. Try again later." });
    }

    try {
      const { passcode } = req.body || {};
      const masterPasscode = getAppPasscode();

      // Fetch dynamic passcode from DB with fallback to env
      let expected = masterPasscode;
      try {
        const dbSettings = await db.select().from(settings).where(eq(settings.id, "global")).limit(1);
        if (dbSettings.length > 0 && dbSettings[0].passcode) {
          expected = dbSettings[0].passcode.trim();
        }
      } catch (dbErr: any) {
        console.warn("AUTH_DB_CHECK_WARN: Could not fetch from DB, using env fallback.", dbErr.message);
      }

      const received = passcode !== undefined && passcode !== null ? String(passcode).trim() : "";

      // Check against both DB passcode and env passcode (master override)
      const isMatch = received !== "" && (received === masterPasscode || received === expected);

      if (!isMatch) {
        passcodeLimiter.recordFailure(limiterKey);
        return res.status(401).json({ error: "Invalid passcode" });
      }

      passcodeLimiter.reset(limiterKey);

      // Create the session first so a misconfigured SESSION_SECRET fails closed before any writes.
      const token = createSessionToken({ authorized: true });

      // Save the last visit metadata for the next visit to display
      const lastVisitDevice = req.headers["user-agent"] || "";
      try {
        await db
          .update(settings)
          .set({
            lastVisitIp: clientIp || null,
            lastVisitTime: new Date().toISOString(),
            lastVisitDevice: lastVisitDevice || null,
          })
          .where(eq(settings.id, "global"));
      } catch (updateErr: any) {
        console.error("Failed to update last visit metadata", updateErr.message);
      }

      res.setHeader("Set-Cookie", setCookieHeader(token));
      return res.status(200).json({ status: "ok" });
    } catch (err: any) {
      console.error("AUTH_ERROR:", err.message);
      return res.status(500).json({ error: "Internal server error" });
    }
  }

  // DELETE - Logout
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", clearCookieHeader());
    return res.status(200).json({ status: "ok" });
  }

  return res.status(405).json({ error: "Method not allowed" });
}
