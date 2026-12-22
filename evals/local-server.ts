// Starts the app on the TEST database, so evals never touch production.
import { spawn } from "node:child_process";
import { createWriteStream, existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { parseEnv } from "node:util";
import { testDatabase } from "../tests/integration/env.js";

const PORT = "3990";
const root = new URL("..", import.meta.url);

export async function startServer(capUsd: number): Promise<{ base: string; stop(): void }> {
  const saved = existsSync(".env.local") ? parseEnv(readFileSync(".env.local", "utf8")) : {};
  const key = process.env.ANTHROPIC_API_KEY ?? saved.ANTHROPIC_API_KEY;
  if (!key) throw new Error("Evals need ANTHROPIC_API_KEY in .env.local");
  const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
  const server = spawn(process.execPath, ["--import", tsx, "src/server.ts"], {
    cwd: root,
    env: {
      ...process.env,
      DATABASE_URL: testDatabase().pooled,
      ANTHROPIC_API_KEY: key,
      AI_DAILY_CAP_USD: String(capUsd),
      PORT,
      TRUST_PROXY: "127.0.0.1", // each customer sends its own address, because limits are per address
    },
  });
  const log = createWriteStream(new URL("server.log", import.meta.url)); // git-ignored
  server.stdout.pipe(log);
  server.stderr.pipe(log);
  const base = `http://127.0.0.1:${PORT}`;
  for (let i = 0; i < 80; i++) {
    if (await fetch(`${base}/health`).then((r) => r.ok, () => false)) return { base, stop: () => server.kill() };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  server.kill();
  throw new Error("The server did not start. See evals/server.log");
}
