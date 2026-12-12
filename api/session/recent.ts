import type { VercelRequest, VercelResponse } from "@vercel/node";
import { db } from "../../src/db/db.js";
import { settings } from "../../src/db/schema.js";
import { eq } from "drizzle-orm";
import { isAuthenticated } from "../../src/lib/auth.js";

/**
 * Last unlock metadata. Without a session only the timestamp is returned (shown on the lock
 * screen); the IP address and device are only returned to signed-in clients.
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const dbSettings = await db.select().from(settings).where(eq(settings.id, "global")).limit(1);
    if (dbSettings.length === 0) {
      return res.status(200).json({});
    }
    const row = dbSettings[0];
    if (!isAuthenticated(req)) {
      return res.status(200).json({ lastVisitTime: row.lastVisitTime });
    }
    return res.status(200).json({
      lastVisitIp: row.lastVisitIp,
      lastVisitTime: row.lastVisitTime,
      lastVisitDevice: row.lastVisitDevice,
    });
  } catch (err: any) {
    console.error("AUTH_ERROR:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}
