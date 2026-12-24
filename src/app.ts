import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyServerOptions } from "fastify";
import { SESSION_COOKIE } from "./auth/authenticate.js";
import type { Context } from "./domain/context.js";
import { dailyBudget, type Budget } from "./genie/budget.js";
import { createChats } from "./genie/chats.js";
import { createGenie } from "./genie/genie.js";
import type { ChatModel } from "./genie/model.js";
import { genieRoutes } from "./genie/route.js";
import { accountRoutes } from "./http/account.js";
import { cleanForwardedFor } from "./http/client-address.js";
import { handleErrors } from "./http/errors.js";
import { orderStream } from "./http/order-stream.js";
import { orderingRoutes } from "./http/ordering.js";
import { mcpRoutes } from "./mcp/route.js";
import { timeRequests } from "./timing.js";

export interface AppOptions {
  secureCookies?: boolean;
  trustProxy?: string;
  logger?: FastifyServerOptions["logger"];
  model?: ChatModel | null; // without one, Genie explains how to order without AI
  budget?: Budget;
  aiMessagesPerVisitor?: number; // per day and address
  webRoot?: string; // folder of the built web page
}

// The page loads only its own files, so injected text could never run a script.
const PAGE_HEADERS = {
  "content-security-policy":
    "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
};

// Without this the browser first loads the script, then asks who is logged in, and only
// then asks for the rest. For somebody with a login cookie it can ask for all of it at once.
const NEEDED_AT_START = ["me", "cart", "genie", "orders"]
  .map((name) => `</api/${name}>; rel=preload; as=fetch; crossorigin`)
  .join(", ");

export async function buildApp(ctx: Context, options: AppOptions = {}) {
  const app = Fastify({
    bodyLimit: 64 * 1024,
    trustProxy: options.trustProxy ?? false,
    logger: options.logger ?? false,
  });
  handleErrors(app);
  timeRequests(app);
  cleanForwardedFor(app); // before the rate limiter reads the address
  await app.register(cookie);
  await app.register(rateLimit, { global: false }); // only routes that ask for it

  app.get("/health", async () => ({ ok: true }));
  accountRoutes(app, ctx, options.secureCookies ?? false);
  orderingRoutes(app, ctx);
  orderStream(app, ctx);
  mcpRoutes(app, ctx);

  const genie = createGenie({
    ctx,
    model: options.model ?? null,
    budget: options.budget ?? dailyBudget(ctx.db, 1),
    log: (entry) => app.log.info(entry),
  });
  genieRoutes(app, ctx, genie, createChats(), options.aiMessagesPerVisitor ?? 40);

  if (options.webRoot) {
    await app.register(fastifyStatic, {
      root: options.webRoot,
      preCompressed: true, // the build wrote a .br and a .gz of each script and stylesheet
      cacheControl: false,
      setHeaders(reply, path) {
        reply.headers(PAGE_HEADERS);
        // Vite puts a content hash in the names under assets/, so those never change.
        const fixed = /[\\/]assets[\\/]/.test(path);
        if (path.endsWith("index.html") && reply.request.cookies[SESSION_COOKIE]) reply.header("link", NEEDED_AT_START);
        reply.header("cache-control", fixed ? "public, max-age=31536000, immutable" : "no-cache");
      },
    });
  }
  return app;
}
