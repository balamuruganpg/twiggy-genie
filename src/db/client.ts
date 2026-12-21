import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema.js";

export function createDb(connectionString: string) {
  const pool = new pg.Pool({
    // Always verify the server certificate. Neon's strings say "require", which a
    // future pg version will treat as encrypted but unverified.
    connectionString: connectionString.replace("sslmode=require", "sslmode=verify-full"),
    max: 10,
    connectionTimeoutMillis: 15_000, // allows for an idle Neon database waking up
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (err) => console.error("Idle database connection lost:", err.message));
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

export type Db = ReturnType<typeof createDb>["db"];
