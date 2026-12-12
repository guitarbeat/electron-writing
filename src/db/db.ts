import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

import type { PoolConfig } from "pg";

const DATABASE_URL = process.env.DATABASE_URL || process.env.POSTGRES_URL;

/**
 * TLS settings for the pool. Certificates are always verified for remote databases (Neon uses
 * publicly trusted certs). TLS is only skipped for local databases or an explicit sslmode=disable.
 */
export function getSslConfig(connectionString: string): PoolConfig["ssl"] {
  try {
    const url = new URL(connectionString);
    const sslmode = url.searchParams.get("sslmode");
    const isLocalHost = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(url.hostname);
    if (sslmode === "disable" || (isLocalHost && !sslmode)) {
      return false;
    }
  } catch {
    // Not a URL; fall through to verified TLS.
  }
  return { rejectUnauthorized: true };
}

let pool: Pool | null = null;
let database: ReturnType<typeof drizzle> | null = null;

function getPool(): Pool {
  if (!pool) {
    if (!DATABASE_URL) {
      throw new Error("DATABASE_URL or POSTGRES_URL environment variable is required");
    }
    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: getSslConfig(DATABASE_URL),
    });
  }
  return pool;
}

export function getDb(): ReturnType<typeof drizzle> {
  if (!database) {
    database = drizzle({ client: getPool() });
  }
  return database;
}

export const db = new Proxy({} as ReturnType<typeof drizzle>, {
  get(_target, prop, receiver) {
    return Reflect.get(getDb() as object, prop, receiver);
  },
});
