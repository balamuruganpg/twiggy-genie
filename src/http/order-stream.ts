// The live order tracker: the page keeps one request open and the server writes to it
// whenever an order moves on. The status itself is still derived from the order's times.
import { setTimeout as sleep } from "node:timers/promises";
import type { FastifyInstance } from "fastify";
import { requestToken, requireUser } from "../auth/authenticate.js";
import type { Context } from "../domain/context.js";
import { listOrders, type OrderView } from "../domain/orders.js";
import { presentOrder } from "../present.js";

/** Also notices within this time when an order was placed or cancelled somewhere else. */
const CHECK_EVERY_MS = 5_000;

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
  const open = new Set<AbortController>();
  // An open stream would otherwise hold up a restart.
  app.addHook("preClose", async () => open.forEach((stream) => stream.abort()));

  const limit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };
  app.get("/api/orders/live", limit, async (request, reply) => {
    // The login is checked again each time, so logging out ends the stream too.
    const read = async () => listOrders(ctx, await requireUser(ctx.db, requestToken(request)));
    let orders = await read(); // a wrong login gets a normal error, before the stream starts

    reply.hijack();
    const { raw } = reply;
    const stream = new AbortController();
    open.add(stream);
    raw.once("close", () => stream.abort());
    raw.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no", // asks proxies not to hold the text back
    });
    try {
      for (let sent = ""; !stream.signal.aborted; orders = await read()) {
        const news = JSON.stringify(orders.map(presentOrder));
        // The server's time travels along, because the clock of a phone can be wrong.
        if (news !== sent) raw.write(`data: {"now":"${new Date().toISOString()}","orders":${news}}\n\n`);
        else raw.write(": still here\n\n"); // proxies close a connection that stays silent
        sent = news;
        if (!orders.some(isActive)) break; // nothing left to follow
        await sleep(untilNextStep(orders), undefined, { signal: stream.signal });
      }
    } catch {
      // The page left, the login ended or the database did not answer. The page asks again if it is still there.
    } finally {
      open.delete(stream);
      raw.end();
    }
  });
}
