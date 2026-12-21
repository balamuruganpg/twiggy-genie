import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const read = (file: string) => (existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {});
const host = (url: string) => new URL(url).hostname.replace("-pooler", "");

/** Returns the test branch URLs, and refuses to run against the app's database. */
export function testDatabase(): { pooled: string; direct: string } {
  const test = { ...read(".env.test.local"), ...process.env };
  const pooled = test.TEST_DATABASE_URL;
  const direct = test.TEST_DATABASE_URL_UNPOOLED;
  if (!pooled || !direct) {
    throw new Error("Integration tests need .env.test.local (see .env.example)");
  }
  const app = { ...read(".env.local"), ...process.env };
  for (const url of [app.DATABASE_URL, app.DATABASE_URL_UNPOOLED]) {
    if (url && [host(pooled), host(direct)].includes(host(url))) {
      throw new Error("Test database is the app database. Use a separate Neon branch.");
    }
  }
  return { pooled, direct };
}
