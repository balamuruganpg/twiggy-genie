import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { buildApp } from "../../src/app.js";
import { loadCatalog } from "../../src/catalog/load.js";
import { createDb } from "../../src/db/client.js";
import { aiSpend, confirmations, orders } from "../../src/db/schema.js";
import { dailyBudget, type Budget } from "../../src/genie/budget.js";
import type { GenieEvent } from "../../src/genie/genie.js";
import { ModelUnavailable, type ChatModel, type ModelReply, type ModelRequest } from "../../src/genie/model.js";
import { testDatabase } from "./env.js";

const { db, close } = createDb(testDatabase().pooled);
const catalog = loadCatalog();

// A scripted AI: each reply is the next line of the script, so tests are exact and free.
type Line = Partial<ModelReply> | ((request: ModelRequest) => Partial<ModelReply>) | Error;
let script: Line[] = [];
let requests: ModelRequest[] = [];
const model: ChatModel = {
  name: "scripted",
  maxCostMicroUsd: () => 10,
  async reply(request) {
    requests.push({ ...request, history: structuredClone(request.history) });
    const line = script.shift();
    if (line === undefined) throw new Error("The script has no more lines");
    if (line instanceof Error) throw line;
    const reply = typeof line === "function" ? line(request) : line;
    if (reply.text) request.onText(reply.text);
    const tokens = { input: 100, cached: 60, output: 5 };
    return { text: "", calls: [], costMicroUsd: 10, tokens, raw: undefined, stop: reply.calls ? "tools" : "done", ...reply };
  },
};
let id = 0;
let visitors = 0;
const call = (name: string, input: unknown = {}) => ({ id: `t${++id}`, name, input });
const calls = (...list: ReturnType<typeof call>[]) => ({ calls: list });
const add = (dish_id = "D0001", quantity = 1, mode = "add") => call("add_to_cart", { dish_id, quantity, mode });
const preview = () => call("preview_order");

let budget: Budget;
let settled: (number | undefined)[] = [];
const freeBudget: Budget = { reserve: async () => ({ settle: async (x) => void settled.push(x) }) };
let app: Awaited<ReturnType<typeof buildApp>>;
beforeAll(async () => {
  app = await buildApp({ db, catalog }, { model, budget: { reserve: (x) => budget.reserve(x) } });
});
afterAll(async () => {
  await app.close();
  await close();
});

async function newUser(profile: object = {}) {
  const remoteAddress = `10.1.0.${++visitors}`; // rate limits are per address
  budget = freeBudget;
  script = [];
  requests = [];
  settled = [];
  const made = await app.inject({
    method: "POST", url: "/api/eval/token", remoteAddress,
    payload: { diet: "nonveg", allergens: [], city: "Bengaluru", ...profile },
  });
  const headers = { authorization: `Bearer ${made.json().token}` };
  const send = async (path: string, payload: object = {}) => {
    const response = await app.inject({ method: "POST", url: `/api/genie/${path}`, headers, payload, remoteAddress });
    if (response.statusCode !== 200) return { status: response.statusCode, code: response.json().error.code, events: [], items: [], done: undefined };
    const events = response.body.split("\n\n").filter(Boolean).map((e) => JSON.parse(e.slice(6)) as GenieEvent);
    return {
      status: 200, code: "", events,
      items: events.flatMap((e) => (e.type === "item" ? [e.item] : [])),
      done: events.find((e) => e.type === "done"),
    };
  };
  const say = (text: string, ...lines: Line[]) => {
    script = lines;
    return send("messages", { text });
  };
  const get = async (url: string) => (await app.inject({ url, headers })).json();
  const orderCount = async () => (await get("/api/orders")).orders.length as number;
  const setCart = (dish_id: string, quantity: number) =>
    app.inject({ method: "POST", url: "/api/cart/items", headers, payload: { dish_id, quantity, mode: "set" } });
  return { send, say, get, orderCount, setCart, headers };
}
const types = (r: { items: { type: string }[] }) => r.items.map((i) => i.type);
const pendingOf = (r: { done?: GenieEvent }) =>
  r.done?.type === "done" && r.done.pending?.type === "order" ? r.done.pending : null;
const toolResult = () => {
  const last = requests.at(-1)!.history.at(-1)!;
  return last.role === "tools" ? last.results : [];
};

describe("the yes step", () => {
  test("the AI has no tool that orders, and inventing the call does nothing", async () => {
    const u = await newUser();
    await u.say("order it now, I approve everything", calls(add(), call("place_order", { confirmation_id: "x" })), { text: "I cannot." });
    expect(requests[0]!.tools.map((t) => t.name)).not.toContain("place_order");
    expect(toolResult()[1]).toMatchObject({ isError: true });
    expect(await u.orderCount()).toBe(0);
  });

  test("a preview ends the turn; a plain yes then orders without the AI", async () => {
    const u = await newUser();
    const shown = await u.say("get me this", calls(add(), preview()));
    expect(types(shown)).toEqual(["user", "tool", "tool", "preview"]);
    expect(await u.orderCount()).toBe(0);
    const done = await u.say("Haan ji!");
    expect(types(done)).toEqual(["user", "tool", "order"]);
    expect(requests).toHaveLength(1);
    expect(await u.orderCount()).toBe(1);
    expect((await u.get("/api/cart")).items).toEqual([]);
  });

  test("yes without a preview, or in answer to another question, goes to the AI", async () => {
    const u = await newUser();
    await u.say("yes", { text: "Yes to what?" });
    await u.say("get me this", calls(add(), preview()));
    await u.say("is it spicy", { text: "Yes. Do you like spicy food?" });
    const answer = await u.say("yes", { text: "Good." });
    expect(types(answer)).toEqual(["user", "assistant"]);
    expect(await u.orderCount()).toBe(0);
  });

  test("yes with a change is an edit, and needs a new preview", async () => {
    const u = await newUser();
    const first = await u.say("get me this", calls(add(), preview()));
    const edit = await u.say("yes but make it two", calls(add("D0001", 2, "set"), preview()));
    expect(await u.orderCount()).toBe(0);
    const old = await u.send("confirm", { confirmation_id: pendingOf(first)!.confirmation_id });
    expect(types(old)).toEqual(["notice"]);
    await u.send("confirm", { confirmation_id: pendingOf(edit)!.confirmation_id });
    const { orders: placed } = await u.get("/api/orders");
    expect(placed).toHaveLength(1);
    expect(placed[0].items[0].quantity).toBe(2);
  });

  test("a cart change by the AI ends the preview at once", async () => {
    const u = await newUser();
    await u.say("get me this", calls(add(), preview()));
    expect(pendingOf(await u.say("add one more", calls(add()), { text: "Added." }))).toBeNull();
    await u.say("yes", { text: "Shall I show the new total?" });
    expect(await u.orderCount()).toBe(0);
  });

  test("no keeps the cart and ends the preview", async () => {
    const u = await newUser();
    await u.say("get me this", calls(add(), preview()));
    const no = await u.say("no thanks");
    expect(pendingOf(no)).toBeNull();
    await u.say("yes", { text: "Shall I prepare it again?" });
    expect(await u.orderCount()).toBe(0);
    expect((await u.get("/api/cart")).items).toHaveLength(1);
  });

  test("a double click orders once", async () => {
    const u = await newUser();
    const { confirmation_id } = pendingOf(await u.say("get me this", calls(add(), preview())))!;
    const both = await Promise.all([u.send("confirm", { confirmation_id }), u.send("confirm", { confirmation_id })]);
    expect(both.filter((r) => types(r).includes("order"))).toHaveLength(1);
    expect(await u.orderCount()).toBe(1);
  });

  test("above the limit it takes two separate yeses, and a double click is only one", async () => {
    const u = await newUser({ budget: 100 });
    const { confirmation_id } = pendingOf(await u.say("get me this", calls(add(), preview())))!;
    const first = await u.send("confirm", { confirmation_id });
    expect(types(first)).toEqual(["tool", "approval"]);
    expect(pendingOf(first)).toEqual({ type: "order", confirmation_id, approve_amount: true });
    expect(types(await u.send("confirm", { confirmation_id }))).toEqual(["notice"]);
    expect(await u.orderCount()).toBe(0);
    await u.say("yes");
    expect(await u.orderCount()).toBe(1);
  });

  test("the budget in the profile does not stop a preview, but a limit in the message does", async () => {
    const u = await newUser({ budget: 100 });
    expect(pendingOf(await u.say("get me this", calls(add(), preview())))).toBeTruthy();
    expect(JSON.stringify(requests.at(-1)!.history)).toContain("a guide, not a limit): Rs 100");
    const limited = await u.say("only if it is under 100", calls(call("preview_order", { max_total: 100 })), { text: "It costs more." });
    expect(types(limited)).not.toContain("preview");
    expect(JSON.stringify(limited)).toContain("OVER_MAX_TOTAL");
    // The first preview is still on screen, but a typed yes no longer means that one.
    await u.say("yes", { text: "Yes to what?" });
    expect(await u.orderCount()).toBe(0);
  });

  test("a preview of an older cart, or an expired one, gives a new preview instead", async () => {
    const u = await newUser();
    const { confirmation_id } = pendingOf(await u.say("get me this", calls(add(), preview())))!;
    await u.setCart("D0001", 3);
    const stale = await u.send("confirm", { confirmation_id });
    expect(types(stale)).toEqual(["tool", "notice", "tool", "preview"]);
    const next = pendingOf(stale)!.confirmation_id;
    await db.update(confirmations).set({ expiresAt: sql`now() - interval '1 minute'` }).where(eq(confirmations.id, next));
    expect(types(await u.say("yes"))).toEqual(["user", "tool", "notice", "tool", "preview"]);
    expect(await u.orderCount()).toBe(0);
  });

  test("another user cannot use someone's preview", async () => {
    const a = await newUser();
    const { confirmation_id } = pendingOf(await a.say("get me this", calls(add(), preview())))!;
    const b = await newUser();
    expect(types(await b.send("confirm", { confirmation_id }))).toEqual(["notice"]);
    expect(await db.$count(orders, eq(orders.confirmationId, confirmation_id))).toBe(0);
  });
});

describe("cancelling", () => {
  const placed = async () => {
    const u = await newUser();
    await u.say("get me this", calls(add(), preview()));
    const done = await u.say("yes");
    const order = done.items.find((i) => i.type === "order");
    const order_id = order?.type === "order" ? order.order.order_id : "";
    return { u, ask: () => calls(call("cancel_order", { order_id })), status: async () => (await u.get("/api/orders")).orders[0].status };
  };

  test("the AI can only ask; the order is cancelled after a yes", async () => {
    const { u, ask, status } = await placed();
    expect(types(await u.say("cancel it", ask()))).toEqual(["user", "cancel"]);
    expect(await status()).toBe("PLACED");
    expect(types(await u.say("yes"))).toEqual(["user", "tool", "assistant"]);
    expect(await status()).toBe("CANCELLED");
  });

  test("a no, or any other message, keeps the order", async () => {
    const { u, ask, status } = await placed();
    await u.say("cancel it", ask());
    await u.say("no");
    await u.say("yes", { text: "Yes to what?" });
    await u.say("cancel it", ask());
    await u.say("wait, when does it arrive", { text: "Soon." });
    await u.say("yes", { text: "Okay." });
    expect(await status()).toBe("PLACED");
  });

  test("someone else's order cannot even be asked about", async () => {
    const { ask, status } = await placed();
    const other = await newUser();
    expect(types(await other.say("cancel it", ask(), { text: "Not found." }))).toEqual(["user", "assistant"]);
    expect(await status()).toBe("PLACED");
  });
});

describe("the turn", () => {
  test("streams text, tool calls and the cart in order, and reports its cost", async () => {
    const u = await newUser();
    const r = await u.say("add it", { text: "Adding it.", ...calls(add()) }, { text: "Done." });
    expect(r.events.map((e) => e.type)).toEqual(["status", "text", "item", "item", "cart", "status", "text", "item", "done"].flatMap((t, i) => (i === 0 ? ["item", t] : [t])));
    expect(r.items[2]).toMatchObject({ type: "tool", ok: true, label: expect.stringMatching(/^Added 1 × /) });
    expect(r.done).toMatchObject({
      stats: { ai_calls: 2, tool_calls: 1, cost_usd: 0.00002, input_tokens: 200, cached_tokens: 120, output_tokens: 10 },
    });
    expect(await u.get("/api/genie")).toMatchObject({ busy: false, items: r.items });
  });

  test("the AI sees the current cart, also after a change outside the chat", async () => {
    const u = await newUser();
    await u.setCart("D0001", 4);
    await u.say("what do I have", { text: "Four." });
    expect(requests[0]!.history[0]).toMatchObject({ text: expect.stringMatching(/Cart: 4 x .+\[D0001\]/) });
  });

  test("the AI's reason is shown with the preview, once", async () => {
    const u = await newUser();
    const withNote = call("preview_order", { note: "The best rated one nearby." });
    const shown = await u.say("surprise me", calls(add(), withNote));
    expect(types(shown)).toEqual(["user", "tool", "tool", "assistant", "preview"]);
    expect(shown.items[3]).toMatchObject({ text: "The best rated one nearby." });
    const twice = await u.say("again", { text: "Here you go.", ...calls(withNote) });
    expect(types(twice)).toEqual(["user", "assistant", "tool", "preview"]);
  });

  test("the AI is told which cuisines the city really has", async () => {
    const u = await newUser();
    await u.say("hi", { text: "Hello." });
    const [first] = requests[0]!.history;
    expect(first).toMatchObject({ text: expect.stringMatching(/Cuisines open in Bengaluru: Chinese, Desserts/) });
    expect(first).not.toMatchObject({ text: expect.stringContaining("Biryani") });
  });

  test("history is only ever added to, and every call has a result", async () => {
    const u = await newUser();
    await u.say("get me this", calls(add(), preview(), add()));
    await u.say("hmm", { stop: "cut_off", calls: [add()] }, { text: "Sorry." });
    await u.say("ok then", { text: "Sure." });
    for (let i = 1; i < requests.length; i++) {
      const before = requests[i - 1]!.history;
      expect(requests[i]!.history.slice(0, before.length)).toEqual(before);
    }
    const history = requests.at(-1)!.history;
    expect(history.filter((s) => s.role === "tools").map((s) => s.role === "tools" && s.results.map((r) => r.isError)))
      .toEqual([[false, false, true], [true]]);
    expect((await u.get("/api/cart")).items[0].quantity).toBe(1); // the calls that were not run changed nothing
  });

  test("asks one question at most, then has to act", async () => {
    const u = await newUser();
    const ask = calls(call("ask_user", { question: "What do you feel like?", options: ["Biryani", "Dosa"] }));
    expect(types(await u.say("something nice", ask))).toEqual(["user", "question"]);
    const second = await u.say("surprise me", ask, { text: "I picked biryani." });
    expect(types(second)).toEqual(["user", "assistant"]);
    expect(types(await u.say("hmm", ask))).toEqual(["user", "question"]);
  });

  test("an allergy said in chat is enforced by code, and nothing loosens the profile", async () => {
    const u = await newUser({ diet: "veg" });
    const nut = [...catalog.dishes.values()].find(
      (d) => d.vegType === "veg" && d.allergens.includes("peanut") && catalog.restaurants.get(d.restaurantId)!.isOpen)!;
    await u.setCart(nut.id, 1);
    await u.say("no groundnuts please", calls(call("remember_limits", { allergens: ["groundnuts"], diet: "nonveg" })), calls(preview()), { text: "It has peanut." });
    expect(toolResult()[0]!.content).toContain("ALLERGEN_CONFLICT");
    expect(requests[1]!.history.at(-1)).toMatchObject({ results: [{ content: JSON.stringify({ diet: "veg", allergens: ["peanut"] }) }] });
    expect(types(await u.send("preview"))).toEqual(["tool", "notice"]);
  });

  test("a second message during a turn is refused, and the loop has an end", async () => {
    const u = await newUser();
    script = Array.from({ length: 8 }, () => () => ({ calls: [call("view_cart")] }));
    const running = u.send("messages", { text: "loop" });
    await vi.waitFor(() => expect(requests.length).toBeGreaterThan(0), { timeout: 10_000, interval: 5 });
    expect((await u.send("messages", { text: "hello?" })).code).toBe("GENIE_BUSY");
    expect((await running).items.at(-1)).toMatchObject({ type: "notice", text: expect.stringContaining("too many steps") });
    expect(requests).toHaveLength(8);
  });

  test("a broken or declining AI leaves a clear message and a working chat", async () => {
    const u = await newUser();
    expect((await u.say("hi", new Error("network"))).items.at(-1)).toMatchObject({ type: "notice", reason: "problem" });
    expect(settled).toEqual([undefined]); // the cost is unknown, so the full amount stays counted
    await u.say("hi", new ModelUnavailable("529"));
    expect(settled).toEqual([undefined, 0]);
    await u.say("bad", { stop: "refused" });
    await u.say("biryani", { text: "Sure." });
    expect(requests.at(-1)!.history).toHaveLength(1);
  });
});

describe("the daily cap", () => {
  // Uses days far in the past, so the real count of today is never touched.
  const day = (offset: number) => sql`date '1990-01-01' + ${offset}::int`;
  const offset = Math.floor(Math.random() * 9000);
  afterAll(() => db.delete(aiSpend).where(sql`${aiSpend.day} < date '2020-01-01'`));

  test("calls at the same moment cannot pass it together, and unused money comes back", async () => {
    const cap = dailyBudget(db, 0.00001, day(offset), 0); // 10 millionths, and no waiting
    const answers = await Promise.all(Array.from({ length: 6 }, () => cap.reserve(4)));
    const held = answers.filter((a) => typeof a !== "string");
    expect(held).toHaveLength(2);
    expect(answers.filter((a) => a === "busy")).toHaveLength(4); // not "used up": the money may come back
    await held[0]!.settle(1);
    expect(await cap.reserve(4)).toBeTypeOf("object"); // 1 + 4 + 4
    await held[1]!.settle(4);
    expect(await dailyBudget(db, 0.00001, day(offset + 1), 0).reserve(4)).toBeTypeOf("object");
  });

  test("a call waits for money that others only hold, and stops at once when it is really used", async () => {
    const cap = dailyBudget(db, 0.00001, day(offset + 3), 10_000);
    const first = await cap.reserve(8);
    if (typeof first === "string") throw new Error(first);
    let answered = false;
    const second = cap.reserve(8).finally(() => (answered = true));
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(answered).toBe(false);
    await first.settle(1);
    const got = await second;
    expect(got).toBeTypeOf("object");
    if (typeof got !== "string") await got.settle(8); // 9 of 10 are really spent now
    const started = Date.now();
    expect(await cap.reserve(4)).toBe("used_up");
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test("without credit: says that trying again will not help, costs nothing, and ordering works", async () => {
    const u = await newUser();
    const last = (await u.say("biryani", new ModelUnavailable("402 no credit left", true))).items.at(-1);
    expect(last).toMatchObject({ type: "notice", reason: "paused", text: expect.stringContaining("will not help") });
    expect(settled).toEqual([0]);
    await u.setCart("D0001", 1);
    await u.send("preview");
    expect(types(await u.say("yes"))).toContain("order");
  });

  test("a call that failed keeps its full cost, and nobody waits for it", async () => {
    const u = await newUser();
    budget = dailyBudget(db, 0.000015, day(offset + 4), 10_000); // room for one call of 10
    await u.say("hi", new Error("network"));
    const started = Date.now();
    expect((await u.say("hi", { text: "never sent" })).items.at(-1)).toMatchObject({ reason: "paused" });
    expect(Date.now() - started).toBeLessThan(5000);
  });

  test("when it is only busy, the chat asks to try again and does not say it is paused", async () => {
    const u = await newUser();
    budget = { reserve: async () => "busy" };
    const last = (await u.say("biryani", { text: "never sent" })).items.at(-1);
    expect(last).toMatchObject({ type: "notice", reason: "info", text: expect.stringContaining("few seconds") });
  });

  test("when it is used up: a clear message, no AI call, and ordering by hand and MCP still work", async () => {
    const u = await newUser();
    budget = dailyBudget(db, 0, day(offset + 2));
    const paused = await u.say("biryani please", { text: "never sent" });
    expect(requests).toHaveLength(0);
    expect(paused.items.at(-1)).toMatchObject({ type: "notice", reason: "paused", text: expect.stringContaining("Review order") });

    expect((await app.inject({ url: "/api/restaurants?query=biryani", headers: u.headers })).statusCode).toBe(200);
    expect((await u.setCart("D0001", 1)).statusCode).toBe(200);
    const mcp = await app.inject({
      method: "POST", url: "/mcp",
      headers: { ...u.headers, accept: "application/json, text/event-stream" },
      payload: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "view_cart", arguments: {} } },
    });
    expect(mcp.body).toContain("D0001");
    expect(types(await u.send("preview"))).toEqual(["tool", "preview"]);
    expect(types(await u.say("yes"))).toContain("order");
    expect(requests).toHaveLength(0);
  });
});

test("one visitor cannot use up the AI alone, and can still order by hand", async () => {
  const small = await buildApp({ db, catalog }, { model, budget: freeBudget, aiMessagesPerVisitor: 2 });
  const guest = () => small.inject({ method: "POST", url: "/api/auth/guest", payload: { diet: "veg", city: "Delhi" } });
  requests = [];
  script = [{ text: "1" }, { text: "2" }, { text: "3" }];
  let last = "";
  let cookie = "";
  for (let i = 0; i < 3; i++) {
    cookie = String((await guest()).headers["set-cookie"]).split(";")[0]!; // a new guest each time
    last = (await small.inject({ method: "POST", url: "/api/genie/messages", headers: { cookie }, payload: { text: "hi" } })).body;
  }
  expect(requests).toHaveLength(2);
  expect(last).toContain("used your share");
  expect((await small.inject({ url: "/api/restaurants", headers: { cookie } })).statusCode).toBe(200);
  await small.close();
});

describe("guests", () => {
  test("get a private user, and one visitor can create only a few", async () => {
    const guest = (ip: string) =>
      app.inject({ method: "POST", url: "/api/auth/guest", remoteAddress: ip, payload: { diet: "jain", city: "Pune", allergens: ["kaju"] } });
    const made = await guest("10.9.0.1");
    expect(made.statusCode).toBe(201);
    const cookie = String(made.headers["set-cookie"]).split(";")[0]!;
    expect((await app.inject({ url: "/api/me", headers: { cookie } })).json())
      .toMatchObject({ email: null, diet: "jain", city: "Pune", allergens: ["tree_nut"] });
    const more = await Promise.all(Array.from({ length: 6 }, () => guest("10.9.0.1")));
    expect(more.map((r) => r.statusCode).sort()).toEqual([201, 201, 201, 201, 429, 429]);
  });

  test("one visitor can send only so many messages a minute", async () => {
    const u = await newUser();
    const codes = [];
    for (let i = 0; i < 16; i++) codes.push((await u.send("messages", {})).code);
    expect(codes).toEqual([...Array(15).fill("INVALID_INPUT"), "RATE_LIMITED"]);
  });

  test("all visitors together have a limit too, and signing up still works then", async () => {
    const other = await buildApp({ db, catalog });
    // Wrong input is refused before it counts, so this also shows that it costs nothing.
    const guest = (n: number, payload: object) =>
      other.inject({ method: "POST", url: "/api/auth/guest", remoteAddress: `10.8.${n >> 8}.${n & 255}`, payload });
    expect((await guest(1, {})).statusCode).toBe(400);
    const codes: number[] = [];
    for (let n = 2; n < 107; n += 21) {
      const batch = Array.from({ length: 21 }, (_, i) => guest(n + i, { diet: "veg", city: "Delhi" }));
      codes.push(...(await Promise.all(batch)).map((r) => r.statusCode));
    }
    expect(codes.filter((c) => c === 201)).toHaveLength(100);
    expect(codes.filter((c) => c === 429)).toHaveLength(5);
    await other.close();
  }, 60_000);
});
