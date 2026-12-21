import { buildApp } from "./app.js";
import { loadCatalog } from "./catalog/load.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const app = await buildApp(
  { db, catalog: loadCatalog() },
  {
    secureCookies: config.NODE_ENV === "production",
    trustProxy: config.TRUST_PROXY,
    logger: { redact: ["req.headers.authorization", "req.headers.cookie"] },
  },
);
app.addHook("onClose", close);

// Hosts send SIGTERM before a restart: finish current requests, then stop.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void app.close());
}
await app.listen({ port: config.PORT, host: "0.0.0.0" });
