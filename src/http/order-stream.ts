// The live order tracker: the page keeps one request open and the server writes to it
// whenever an order moves on. The status itself is still derived from the order's times.
import { setTimeout as sleep } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import { requestToken, requireUser } from "../auth/authenticate.js";
import type { Context } from "../domain/context.js";
import { DomainError } from "../errors.js";
import { listOrders, type OrderView } from "../domain/orders.js";
import { presentOrder } from "../present.js";

/** Also notices within this time when an order was placed or cancelled somewhere else. */
const CHECK_EVERY_MS = 5_000;
/** Then the page connects again by itself. Longer than an order takes at demo speed. */
const LONGEST_MS = 15 * 60_000;
const MOST_PER_USER = 5; // open pages
const MOST_PER_ADDRESS = 40; // guest accounts are free, so one person could have many
const MOST_IN_ALL = 300;

const isActive = (order: OrderView) => order.status !== "DELIVERED" && order.status !== "CANCELLED";

/**
 * Until just after the next step of any order, but never longer than one check. The database's
 * clock decides the status. If ours runs ahead, a step looks overdue: then ask again each second.
 */
function untilNextStep(orders: OrderView[]): number {
  const waits = orders.filter(isActive).map(({ status, timeline }) => {
    const next = timeline[timeline.findIndex((step) => step.status === status) + 1]!;
    return next.at.getTime() - Date.now() + 100;
  });
  return Math.max(1_000, Math.min(CHECK_EVERY_MS, ...waits));
}

export function orderStream(app: FastifyInstance, ctx: Context): void {
  const open = new Map<AbortController, { userId: string; ip: string }>();
  let closing = false;
  // An open stream would otherwise hold up a restart.
  app.addHook("preClose", async () => {
    closing = true;
    open.forEach((_who, stream) => stream.abort());
  });

  const limit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
  app.get("/api/orders/live", limit, async (request, reply) => {
    const { raw } = reply;
    const stream = new AbortController();
    raw.once("close", () => stream.abort()); // before the first wait, or an early leave goes unnoticed
    const login = () => requireUser(ctx.db, requestToken(request));
    const userId = await login(); // a wrong login gets a normal error, before the stream starts
    const others = [...open.values()];
    const pages = others.filter((other) => other.userId === userId).length;
    const nearby = others.filter((other) => other.ip === request.ip).length;
    if (pages >= MOST_PER_USER || nearby >= MOST_PER_ADDRESS || open.size >= MOST_IN_ALL) {
      throw new DomainError("RATE_LIMITED", "Too many open order trackers.", "Close another Twiggy page, then retry.");
    }
    open.set(stream, { userId, ip: request.ip });
    if (closing) stream.abort(); // it came in at the last moment
    const tooLong = setTimeout(() => stream.abort(), LONGEST_MS);
    try {
      let orders = await listOrders(ctx, userId);
      reply.hijack();
      raw.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        "x-accel-buffering": "no", // asks proxies not to hold the text back
        connection: "close", // or the finished connection would still hold up a restart
      });
      // The login is checked again each time, so logging out ends the stream too.
      for (let sent = ""; !stream.signal.aborted; orders = await listOrders(ctx, await login())) {
        const news = JSON.stringify(orders.map(presentOrder));
        // The server's time travels along, because the clock of a phone can be wrong.
        if (news !== sent) raw.write(`data: {"now":"${new Date().toISOString()}","orders":${news}}\n\n`);
        else raw.write(": still here\n\n"); // proxies close a connection that stays silent
        sent = news;
        if (!orders.some(isActive)) break; // nothing left to follow
        await sleep(untilNextStep(orders), undefined, { signal: stream.signal });
      }
    } catch (error) {
      if (!raw.headersSent) throw error; // nothing was sent yet, so a normal error still works
      // The page left, the login ended or the database did not answer. The page asks again if it is still there.
    } finally {
      clearTimeout(tooLong);
      open.delete(stream);
      if (raw.headersSent) raw.end();
    }
  });
}
