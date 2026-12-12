import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../src/db/db.js";
import { settings, DEFAULT_SETTINGS } from "../../src/db/schema.js";
import { eq } from "drizzle-orm";
import { isAuthenticated, requireJson } from "../../src/lib/auth.js";
import { sanitizeSettings, toPublicSettings } from "../../src/lib/settings.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const isAuth = isAuthenticated(req);

  // GET - Get settings (public for theme, title, etc; private fields stripped if unauthenticated).
  // Never writes: the row is created by the first authenticated PATCH or import.
  if (req.method === "GET") {
    let data: Record<string, unknown>;
    try {
      const results = await db.select().from(settings).where(eq(settings.id, "global")).limit(1);
      data = results.length > 0 ? results[0] : { ...DEFAULT_SETTINGS, updatedAt: new Date() };
    } catch (err: any) {
      console.warn("API Error (Settings GET):", err.message);
      data = { ...DEFAULT_SETTINGS, updatedAt: new Date() };
    }
    return res.status(200).json(isAuth ? data : toPublicSettings(data));
  }

  // PATCH - Update settings (including theme) requires a session
  if (req.method === "PATCH") {
    if (!isAuth) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    if (!requireJson(req, res)) return;

    const body = req.body;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return res.status(400).json({ error: "Request body must be a JSON object" });
    }
    const { data: filteredBody, errors } = sanitizeSettings(body, { allowPasscode: true });
    const lastModifiedBy = body.lastModifiedBy;
    if (lastModifiedBy !== undefined && (typeof lastModifiedBy !== "string" || lastModifiedBy.length > 100)) {
      errors.push("Invalid value for lastModifiedBy");
    }
    if (errors.length > 0) {
      return res.status(400).json({ error: "Invalid settings", details: errors });
    }

    const isThemeOnly = Object.keys(body).every((k) => k === "theme" || k === "lastModifiedBy");

    try {
      const currentSettings = await db.select().from(settings).where(eq(settings.id, "global")).limit(1);

      const updateData: any = {
        ...filteredBody,
        updatedAt: new Date(),
        lastModifiedBy: lastModifiedBy || "A Writer",
      };

      if (updateData.lastModifiedBy !== "System" && !isThemeOnly) {
        updateData.setupUpdateCount = (currentSettings[0]?.setupUpdateCount || 0) + 1;
      }

      if (currentSettings.length === 0) {
        await db.insert(settings).values({
          ...DEFAULT_SETTINGS,
          id: "global",
          ...updateData,
        });
      } else {
        await db.update(settings).set(updateData).where(eq(settings.id, "global"));
      }

      return res.status(200).json(updateData);
    } catch (err: any) {
      console.error("API Error:", err.message);
      return res.status(500).json({ error: "Internal server error" });
    }
  }

  return res.status(405).json({ error: "Method not allowed" });
}
