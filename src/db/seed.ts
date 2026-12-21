import { loadConfig } from "../config.js";
import { createDb } from "./client.js";
import { DEMO_EMAIL, seedDemoUser } from "./demo-user.js";

const { db, close } = createDb(loadConfig().DATABASE_URL);
try {
  await seedDemoUser(db);
  console.log(`Seeded ${DEMO_EMAIL}`);
} finally {
  await close();
}
