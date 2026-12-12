import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createSessionToken, setCookieHeader, requireJson } from "../../src/lib/auth.js";

export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  if (!requireJson(req, res)) return;

  // Easter egg (kept on purpose): after 3 failed attempts Smeemo lets the user through.
  const { attempts } = req.body || {};
  
  if (typeof attempts !== "number" || attempts < 3) {
    return res.status(403).json({ error: "Not yet" });
  }

  console.log(`AUTH_BYPASS: Smeemo is letting the user through after ${attempts} failed attempts.`);
  
  try {
    const token = createSessionToken({ authorized: true, bypass: true });
    res.setHeader("Set-Cookie", setCookieHeader(token));
    return res.status(200).json({ status: "ok", bypass: true });
  } catch (err: any) {
    console.error("AUTH_ERROR:", err.message);
    return res.status(500).json({ error: "Internal server error" });
  }
}
