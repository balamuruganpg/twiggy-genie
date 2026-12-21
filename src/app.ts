import Fastify from "fastify";

export function buildApp() {
  const app = Fastify({ logger: { redact: ["req.headers.authorization", "req.headers.cookie"] } });
  app.get("/health", async () => ({ ok: true }));
  return app;
}
