import { loadConfig } from "../config.js";
import { DEMO_EMAIL } from "../constants.js";
import { createDb } from "./client.js";
import { seedDemoUser } from "./demo-user.js";

const { db, close } = createDb(loadConfig().DATABASE_URL);
try {
  await seedDemoUser(db);
  console.log(`Seeded ${DEMO_EMAIL}`);
} finally {
  await close();
}
