import { drizzle } from "drizzle-orm/node-postgres";
import { TimedPool } from "../timing.js";
import * as schema from "./schema.js";

export function createDb(connectionString: string) {
  const pool = new TimedPool({
    // Always verify the server certificate. Neon's strings say "require", which a
    // future pg version will treat as encrypted but unverified.
    connectionString: connectionString.replace("sslmode=require", "sslmode=verify-full"),
    max: 10,
    connectionTimeoutMillis: 15_000, // allows for an idle Neon database waking up
    // The default closes a connection after 10 quiet seconds. Opening a new one took 0.3 to 3
    // seconds on the live site, so everybody who paused to read had to wait at the next tap.
    idleTimeoutMillis: 3 * 60_000,
    // Asks a quiet connection every 30 seconds whether it is still there, so one that died
    // is thrown away instead of being handed to the next request.
    keepAlive: true,
    keepAliveInitialDelayMillis: 30_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (err) => console.error("Idle database connection lost:", err.message));
  return { db: drizzle(pool, { schema }), close: () => pool.end() };
}

export type Db = ReturnType<typeof createDb>["db"];
