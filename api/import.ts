import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../src/db/db.js";
import { entries, settings } from "../src/db/schema.js";
import { isAuthenticated, requireJson } from "../src/lib/auth.js";
import { sanitizeSettings } from "../src/lib/settings.js";

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (!isAuthenticated(req)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!requireJson(req, res)) return;

  const { entries: importEntries, settings: importSettings, mode = "merge" } = req.body || {};

  if (mode !== "merge" && mode !== "replace") {
    return res.status(400).json({ error: "mode must be 'merge' or 'replace'" });
  }
  if (importEntries !== undefined && importEntries !== null && !Array.isArray(importEntries)) {
    return res.status(400).json({ error: "entries must be an array" });
  }

  // Strict allow-list shared with PATCH /api/settings (passcode is never imported).
  const { data: filteredSettings, errors } = sanitizeSettings(importSettings, { allowPasscode: false });
  if (errors.length > 0) {
    return res.status(400).json({ error: "Invalid settings", details: errors });
  }
  const hasSettings = importSettings !== undefined && importSettings !== null;

  try {
    
    await db.transaction(async (tx) => {
      if (mode === "replace") {
        await tx.delete(entries);
      }

      if (importEntries && Array.isArray(importEntries)) {
        for (const entry of importEntries) {
          if (!entry || typeof entry.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) continue;

          const parsedAaron = parseInt(entry.aaronWords);
          const parsedElectra = parseInt(entry.electraWords);
          const parsedAaronTime = parseInt(entry.aaronTime);
          const parsedElectraTime = parseInt(entry.electraTime);

          if ((!isNaN(parsedAaron) && parsedAaron < 0) || (!isNaN(parsedElectra) && parsedElectra < 0) || 
              (!isNaN(parsedAaronTime) && parsedAaronTime < 0) || (!isNaN(parsedElectraTime) && parsedElectraTime < 0)) continue;

          await tx.insert(entries).values({
            id: entry.date,
            date: entry.date,
            aaronWords: isNaN(parsedAaron) ? 0 : parsedAaron,
            electraWords: isNaN(parsedElectra) ? 0 : parsedElectra,
            aaronTime: isNaN(parsedAaronTime) ? 0 : parsedAaronTime,
            electraTime: isNaN(parsedElectraTime) ? 0 : parsedElectraTime,
            note: entry.note || "",
            createdAt: entry.createdAt ? new Date(entry.createdAt) : new Date(),
            updatedAt: new Date(),
          }).onConflictDoUpdate({
            target: entries.id,
            set: {
              aaronWords: isNaN(parsedAaron) ? 0 : parsedAaron,
              electraWords: isNaN(parsedElectra) ? 0 : parsedElectra,
              aaronTime: isNaN(parsedAaronTime) ? 0 : parsedAaronTime,
              electraTime: isNaN(parsedElectraTime) ? 0 : parsedElectraTime,
              note: entry.note || "",
              updatedAt: new Date(),
            }
          });
        }
      }

      if (hasSettings) {
        await tx.insert(settings).values({
          ...(filteredSettings as any),
          id: "global",
          isSetupComplete: true,
          updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: settings.id,
          set: {
            ...(filteredSettings as any),
            isSetupComplete: true,
            updatedAt: new Date(),
          }
        });
      }
    });
    return res.status(200).json({ status: "ok", count: importEntries?.length || 0 });
  } catch (err: any) {
    console.error("API Error:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}
