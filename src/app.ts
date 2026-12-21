import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyServerOptions } from "fastify";
import type { Context } from "./domain/context.js";
import { accountRoutes } from "./http/account.js";
import { handleErrors } from "./http/errors.js";
import { orderingRoutes } from "./http/ordering.js";
import { mcpRoutes } from "./mcp/route.js";

export interface AppOptions {
  secureCookies?: boolean;
  trustProxy?: string;
  logger?: FastifyServerOptions["logger"];
}

export async function buildApp(ctx: Context, options: AppOptions = {}) {
  const app = Fastify({
    bodyLimit: 64 * 1024,
    trustProxy: options.trustProxy ?? false,
    logger: options.logger ?? false,
  });
  handleErrors(app);
  await app.register(cookie);
  await app.register(rateLimit, { global: false }); // only routes that ask for it

  app.get("/health", async () => ({ ok: true }));
  accountRoutes(app, ctx, options.secureCookies ?? false);
  orderingRoutes(app, ctx);
  mcpRoutes(app, ctx);
  return app;
}
