import type { VercelRequest, VercelResponse } from "@vercel/node";
import { getAppPasscode } from "../../src/lib/auth.js";

// Smeemo's hint easter egg: after 3 wrong tries the lock screen auto-types this code.
// Kept intentionally; see README "Passcode easter egg".
export default function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  return res.status(200).json({ hint: getAppPasscode() });
}
