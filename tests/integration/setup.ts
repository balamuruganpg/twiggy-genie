import { migrate } from "drizzle-orm/node-postgres/migrator";
import { createDb } from "../../src/db/client.js";
import { testDatabase } from "./env.js";

/** Runs once before the integration tests: brings the test branch up to date. */
export default async function setup() {
  const { db, close } = createDb(testDatabase().direct);
  try {
    await migrate(db, { migrationsFolder: "./drizzle" });
  } finally {
    await close();
  }
}
