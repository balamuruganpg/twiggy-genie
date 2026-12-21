import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
await buildApp().listen({ port: config.PORT, host: "0.0.0.0" });
