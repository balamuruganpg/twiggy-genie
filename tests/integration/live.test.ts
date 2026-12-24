// The live order tracker and the timing log, through the real HTTP app.
import { eq, sql } from "drizzle-orm";
import { afterAll, expect, test, vi } from "vitest";
import { buildApp } from "../../src/app.js";
import { loadCatalog } from "../../src/catalog/load.js";
import { createDb } from "../../src/db/client.js";
import { orders } from "../../src/db/schema.js";
import type { presentOrder } from "../../src/present.js";
import { testDatabase } from "./env.js";

const { db, close } = createDb(testDatabase().pooled);
const app = await buildApp({ db, catalog: loadCatalog() });
afterAll(async () => {
  await app.close();
  await close();
});

type Order = ReturnType<typeof presentOrder>;

async function newUser(from = app) {
  const profile = { diet: "nonveg", allergens: [], city: "Bengaluru" };
  const { token } = (await from.inject({ method: "POST", url: "/api/eval/token", payload: profile })).json();
  const headers = { authorization: `Bearer ${token}` };
  const post = async (url: string, payload: object) => (await from.inject({ method: "POST", url, headers, payload })).json();
  const order = async (): Promise<Order> => {
    await post("/api/cart/items", { dish_id: "D0001", quantity: 1 });
    const { confirmation_id } = await post("/api/orders/preview", {});
    const placed = await post("/api/orders", { confirmation_id });
    expect(placed).toMatchObject({ status: "PLACED" });
    return placed;
  };
  /** Resolves when the server ends the stream. */
  const follow = async () => {
    const { body, headers: sent } = await from.inject({ url: "/api/orders/live", headers });
    expect(sent["content-type"]).toContain("text/event-stream");
    return body.split("\n\n").filter((part) => part.startsWith("data: "))
      .map((part) => JSON.parse(part.slice(6)) as { now: string; orders: Order[] });
  };
  return { headers, post, order, follow };
}

test.concurrent("the tracker is told when an order moves on, and the stream ends with the last order", async () => {
  const user = await newUser();
  const order = await user.order();
  const total = Date.parse(order.timeline.at(-1)!.at) - Date.parse(order.placed_at);
  const age = (total - 2_000) / 1000; // two seconds before the delivery
  await db.update(orders).set({ placedAt: sql`now() - make_interval(secs => ${age})` }).where(eq(orders.id, order.order_id));
  const news = await user.follow();
  expect(news.map((n) => n.orders[0]!.status)).toEqual(["OUT_FOR_DELIVERY", "DELIVERED"]);
  expect(Date.parse(news[1]!.now) - Date.parse(news[0]!.now)).toBeLessThan(4_500); // told soon, even if our clock is wrong
});

test.concurrent("it notices an order that was cancelled elsewhere, and says nothing twice", async () => {
  const user = await newUser();
  const order = await user.order();
  const following = user.follow();
  await user.post(`/api/orders/${order.order_id}/cancel`, {});
  const seen = (await following).map((n) => n.orders[0]!.status);
  expect(seen.at(-1)).toBe("CANCELLED");
  expect(new Set(seen).size).toBe(seen.length);
});

test.concurrent("without orders it ends at once, without a login it is refused, and nobody sees another user's orders", async () => {
  await (await newUser()).order();
  expect((await (await newUser()).follow()).map((n) => n.orders)).toEqual([[]]);
  const refused = await app.inject({ url: "/api/orders/live" });
  expect([refused.statusCode, refused.json().error.code]).toEqual([401, "UNAUTHENTICATED"]);
});

test.concurrent("one user can keep only a few trackers open, and a page that left frees its place", async () => {
  const other = await buildApp({ db, catalog: loadCatalog() });
  await other.listen({ port: 0, host: "127.0.0.1" });
  const url = `http://127.0.0.1:${(other.server.address() as { port: number }).port}/api/orders/live`;
  const user = await newUser(other);
  await user.order();
  const pages = Array.from({ length: 5 }, () => new AbortController());
  const ends: Promise<unknown>[] = [];
  const open = async (signal?: AbortSignal) => {
    const answer = await fetch(url, { headers: user.headers, signal });
    ends.push(answer.text().catch(() => {})); // reads along, as a browser does
    return answer.status;
  };
  const answers = [];
  for (const page of pages) answers.push(await open(page.signal));
  expect(answers).toEqual([200, 200, 200, 200, 200]);
  expect(await open()).toBe(429);
  pages[0]!.abort();
  await vi.waitFor(async () => {
    expect(await open()).toBe(200);
  }, { timeout: 5_000, interval: 300 });
  const started = Date.now();
  const closed = other.close();
  await Promise.all(ends); // the pages are still there, but the server ends their streams
  expect(Date.now() - started).toBeLessThan(2_000);
  await closed;
});

test.concurrent("an open stream does not hold up a restart", async () => {
  const other = await buildApp({ db, catalog: loadCatalog() });
  const user = await newUser(other);
  await user.order();
  const following = user.follow();
  await new Promise((resolve) => setTimeout(resolve, 1_000));
  const started = Date.now();
  await other.close();
  await following;
  expect(Date.now() - started).toBeLessThan(2_000);
});

test.concurrent("each request logs its server time and its database time, also when many run at once", async () => {
  const lines: Record<string, unknown>[] = [];
  const logger = { stream: { write: (line: string) => void lines.push(JSON.parse(line)) } };
  const app = await buildApp({ db, catalog: loadCatalog() }, { logger }); // its own log
  const user = await newUser(app);
  const answers = await Promise.all(
    Array.from({ length: 12 }, () => app.inject({ method: "POST", url: "/api/cart/items", headers: user.headers, payload: { dish_id: "D0001", quantity: 1 } })),
  );
  const logged = lines.filter((line) => line.timing === "/api/cart/items") as unknown as Record<"server_ms" | "db_ms" | "db_connect_ms" | "db_queries", number>[];
  expect(logged).toHaveLength(12);
  for (const { server_ms, db_ms, db_connect_ms, db_queries } of logged) {
    expect(db_ms).toBeGreaterThan(0);
    expect(db_ms).toBeLessThanOrEqual(server_ms + 1);
    expect(db_connect_ms).toBeLessThanOrEqual(db_ms);
    expect(db_queries).toBe(logged[0]!.db_queries); // none counted for somebody else
  }
  expect(answers[0]!.headers["server-timing"]).toMatch(/^total;dur=[\d.]+, db;dur=[\d.]+, connect;dur=[\d.]+$/);
  const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "nobody@example.com", password: "wrong-password" } });
  expect([login.statusCode, login.headers["server-timing"]]).toEqual([401, undefined]);
});
