import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { buildApp } from "./app.js";
import { loadCatalog } from "./catalog/load.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";
import { dailyBudget } from "./genie/budget.js";
import { createModel } from "./genie/model.js";

const config = loadConfig();
const { db, close } = createDb(config.DATABASE_URL);
const model = createModel(config);
const webRoot = resolve("dist/web"); // npm run build:web
const app = await buildApp(
  { db, catalog: loadCatalog() },
  {
    secureCookies: config.NODE_ENV === "production",
    trustProxy: config.TRUST_PROXY,
    model,
    budget: dailyBudget(db, config.AI_DAILY_CAP_USD),
    aiMessagesPerVisitor: config.AI_MESSAGES_PER_VISITOR,
    webRoot: existsSync(webRoot) ? webRoot : undefined,
    logger: { redact: ["req.headers.authorization", "req.headers.cookie"] },
  },
);
app.addHook("onClose", close);
app.log.info({ ai: model?.name ?? "off: no API key", dailyCapUsd: config.AI_DAILY_CAP_USD });

// Hosts send SIGTERM before a restart: finish current requests, then stop.
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => void app.close());
}
await app.listen({ port: config.PORT, host: "0.0.0.0" });
