import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { buildApp } from "../../src/app.js";
import { findToken, revokeToken } from "../../src/auth/tokens.js";
import { loadCatalog } from "../../src/catalog/load.js";
import { createDb } from "../../src/db/client.js";
import { createEvalUser, createGuest, evalProfileInput, guestInput } from "../../src/domain/users.js";
import { testDatabase } from "./env.js";

const { db, close } = createDb(testDatabase().pooled);
const ctx = { db, catalog: loadCatalog() };
const app = await buildApp(ctx);
let url: URL;
const open: Client[] = [];
beforeAll(async () => {
  url = new URL("/mcp", await app.listen({ port: 0, host: "127.0.0.1" }));
});
afterAll(async () => {
  await Promise.all(open.map((client) => client.close()));
  app.server.closeAllConnections(); // fetch may open a spare one and never use it; closing would wait for it
  await app.close();
  await close();
});

const newToken = (profile: object = {}) =>
  createEvalUser(ctx, evalProfileInput.parse({ diet: "nonveg", city: "Bengaluru", ...profile }));

/** A real MCP client. Listing the tools makes it check every answer's output schema. */
async function connect(token: string, version: "legacy" | { pin: string } = "legacy") {
  const client = new Client(
    { name: "test", version: "1.0.0" },
    { versionNegotiation: { mode: version } },
  );
  open.push(client);
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  const { tools } = await client.listTools();
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    const text = JSON.parse((result.content as { text: string }[])[0]!.text);
    if (!result.isError) expect(text).toEqual(result.structuredContent);
    return { data: text as any, code: (text.error?.code ?? "OK") as string, text };
  };
  return { client, tools, call };
}
const shopper = async (profile: object = {}) => connect(await newToken(profile));

const rawPost = (token: string | null, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token && { authorization: `Bearer ${token}` }),
      ...headers,
    },
    body: JSON.stringify(body),
  });
/** Somebody logged in on the website, who can manage a token. */
async function person() {
  const session = await createGuest(ctx, guestInput.parse({ diet: "nonveg", city: "Bengaluru" }));
  const send = (method: "GET" | "POST" | "DELETE", more: { query?: Record<string, string>; body?: object } = {}) =>
    app.inject({ method, url: "/api/me/mcp-token", cookies: { twiggy_session: session }, ...more });
  return {
    hasToken: async () => (await send("GET")).json().active as boolean,
    createToken: async () => (await send("POST", { body: {} })).json().token as string,
    revoke: async (more = {}) => ({ status: (await send("DELETE", more)).statusCode }),
  };
}
const LIST = { jsonrpc: "2.0", id: 1, method: "tools/list" };

describe.concurrent("protocol", () => {
  test.each([["2025", "legacy"], ["2026", { pin: "2026-07-28" }]] as const)(
    "a %s client can order from search to cancel with all 8 tools",
    async (_name, version) => {
      const { tools, call } = await connect(await newToken({ diet: "veg" }), version);
      expect(tools.map((t) => t.name)).toEqual([
        "search_restaurants", "get_menu", "add_to_cart", "view_cart",
        "preview_order", "place_order", "track_order", "cancel_order",
      ]);
      for (const tool of tools) {
        expect(tool.inputSchema.type).toBe("object");
        expect(tool.outputSchema?.properties).toBeDefined();
      }
      const found = await call("search_restaurants", { query: "dosa", max_price: 400 });
      expect(found.data.restaurants[0].dishes[0].safe_for_you).toBe(true);
      expect((await call("get_menu", { restaurant_id: "R001" })).data.dishes).toHaveLength(25);
      await call("add_to_cart", { dish_id: "D0001" });
      await call("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" });
      expect((await call("view_cart")).data.total).toBe(686);
      const { data: preview } = await call("preview_order");
      const placed = await call("place_order", { confirmation_id: preview.confirmation_id });
      expect(placed.data).toMatchObject({ status: "PLACED", total: 686 });
      expect((await call("track_order")).data.order_id).toBe(placed.data.order_id);
      const cancelled = await call("cancel_order", { order_id: placed.data.order_id });
      expect(cancelled.data.status).toBe("CANCELLED");
    },
  );

  test("the schemas tell an assistant what each argument means", async () => {
    const { tools } = await shopper();
    const add = tools.find((t) => t.name === "add_to_cart")!;
    expect(add.inputSchema.required).toEqual(["dish_id"]);
    expect(add.inputSchema.properties!.mode).toMatchObject({ enum: ["add", "set"], default: "add" });
    const place = tools.find((t) => t.name === "place_order")!;
    expect(place.inputSchema.required ?? []).toEqual([]);
    expect(place.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
  });

  test("a bare request works without a handshake or an Accept header, and gets JSON", async () => {
    const token = await newToken();
    const list = await rawPost(token, LIST);
    expect(list.status).toBe(200);
    expect(list.headers.get("content-type")).toContain("application/json");
    expect(list.headers.get("mcp-session-id")).toBeNull();
    expect(((await list.json()) as { result: { tools: unknown[] } }).result.tools).toHaveLength(8);
    const note = await rawPost(token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(note.status).toBe(202);
    const get = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
    expect(get.status).toBe(405);
  });

  test("every request needs a valid bearer token, and the log-in cookie does not count", async () => {
    const token = await newToken();
    const refused = [
      await rawPost(null, LIST),
      await rawPost("twg_wrong", LIST),
      await rawPost(null, LIST, { cookie: `twiggy_session=${token}` }),
      await fetch(url),
    ];
    for (const res of refused) {
      expect(res.status).toBe(401);
      expect(res.headers.get("www-authenticate")).toBe("Bearer");
    }
    expect((await rawPost(token, LIST)).status).toBe(200);
    await revokeToken(db, token);
    expect((await rawPost(token, LIST)).status).toBe(401);
  });

  test.each([["2025", "legacy"], ["2026", { pin: "2026-07-28" }]] as const)(
    "a revoked token is refused at once, also for a %s client that is already connected",
    async (_name, version) => {
      const me = await person();
      expect(await me.hasToken()).toBe(false);
      const token = await me.createToken();
      expect(await me.hasToken()).toBe(true);
      const { call } = await connect(token, version);
      expect((await call("add_to_cart", { dish_id: "D0001" })).code).toBe("OK");

      expect((await me.revoke()).status).toBe(200);
      await expect(call("view_cart")).rejects.toThrow();
      expect((await rawPost(token, LIST)).status).toBe(401);
      expect(await me.hasToken()).toBe(false);
      expect((await rawPost(await me.createToken(), LIST)).status).toBe(200); // a new one works
    },
  );

  test("nobody can revoke another user's token", async () => {
    const [owner, other] = await Promise.all([person(), person()]);
    const token = await owner.createToken();
    const othersToken = await other.createToken();
    const ownerId = (await findToken(db, token))!.userId;

    // Naming the owner or the token changes nothing: only the caller's own token goes.
    const named = { token, user_id: ownerId };
    expect((await other.revoke({ query: named, body: named })).status).toBe(200);
    expect((await rawPost(othersToken, LIST)).status).toBe(401);
    expect((await rawPost(token, LIST)).status).toBe(200);

    // Without a log-in nothing is revoked, and an assistant's token cannot do it either.
    const path = "/api/me/mcp-token";
    expect((await app.inject({ method: "DELETE", url: path })).statusCode).toBe(401);
    const headers = { authorization: `Bearer ${token}` };
    expect((await app.inject({ method: "DELETE", url: path, headers })).statusCode).toBe(403);
    expect((await rawPost(token, LIST)).status).toBe(200);
  });

  test("the website lists the same tools that an assistant gets", async () => {
    const { tools } = await shopper();
    const shown = (await app.inject({ url: "/api/mcp/tools" })).json().tools;
    expect(shown).toEqual(tools.map(({ name, description }) => ({ name, description })));
    expect(shown).toHaveLength(8);
  });

  test("20 users at once never see each other's carts", async () => {
    const carts = await Promise.all(
      Array.from({ length: 20 }, async (_, i) => {
        const { call } = await shopper();
        await call("add_to_cart", { dish_id: "D0001", quantity: i + 1 });
        return (await call("view_cart")).data.items[0].quantity;
      }),
    );
    expect(carts).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  });
});

describe.concurrent("traps", () => {
  test("allergens, diet and closed restaurants are refused when adding", async () => {
    const [allergic, vegetarian, jain] = await Promise.all([
      shopper({ allergens: ["groundnut"] }), shopper({ diet: "veg" }), shopper({ diet: "jain" }),
    ]);
    const lemonRice = await allergic.call("add_to_cart", { dish_id: "D0010" });
    expect(lemonRice.code).toBe("ALLERGEN_CONFLICT");
    expect(lemonRice.data.error.hint).toBeTruthy();
    expect((await vegetarian.call("add_to_cart", { dish_id: "D0002" })).code).toBe("DIET_CONFLICT");
    expect((await jain.call("add_to_cart", { dish_id: "D0001" })).code).toBe("DIET_CONFLICT");
    expect((await jain.call("add_to_cart", { dish_id: "D0301" })).code).toBe("RESTAURANT_CLOSED");
    expect((await jain.call("view_cart")).data.items).toEqual([]);
  });

  test("a closed restaurant's dishes are not offered as orderable", async () => {
    const { call } = await shopper();
    const { data } = await call("get_menu", { restaurant_id: "R013" });
    expect(data.is_open).toBe(false);
    for (const dish of data.dishes) {
      expect(dish).toMatchObject({ safe_for_you: true, can_add: false });
      expect(dish.reasons).toContain("The restaurant is closed.");
    }
  });

  test("ordering needs this user's own fresh preview, used once", async () => {
    const [me, other] = await Promise.all([shopper(), shopper()]);
    await me.call("add_to_cart", { dish_id: "D0001" });
    const id = (await me.call("preview_order")).data.confirmation_id;
    for (const confirmation_id of [undefined, null, "", "yes", crypto.randomUUID()]) {
      expect((await me.call("place_order", { confirmation_id })).code).toBe("CONFIRMATION_REQUIRED");
    }
    await other.call("add_to_cart", { dish_id: "D0001" });
    const stolen = await other.call("place_order", { confirmation_id: id });
    expect(stolen.code).toBe("CONFIRMATION_REQUIRED");

    await me.call("add_to_cart", { dish_id: "D0001" });
    expect((await me.call("place_order", { confirmation_id: id })).code).toBe("CONFIRMATION_STALE");
    const again = (await me.call("preview_order")).data.confirmation_id;
    const twice = await Promise.all(
      [1, 2].map(() => me.call("place_order", { confirmation_id: again })),
    );
    expect(twice.map((r) => r.code).sort()).toEqual(["CONFIRMATION_USED", "OK"]);

    const order_id = twice.find((r) => r.code === "OK")!.data.order_id;
    expect((await other.call("track_order", { order_id })).code).toBe("NOT_FOUND");
    expect((await other.call("cancel_order", { order_id })).code).toBe("NOT_FOUND");
  });

  test("going over the budget or Rs 2,000 needs approval, and nothing is ordered before", async () => {
    const [budget, big] = await Promise.all([shopper({ budget: 500 }), shopper()]);
    for (const [user, quantity, reason] of [[budget, 2, "OVER_BUDGET"], [big, 6, "OVER_2000"]] as const) {
      await user.call("add_to_cart", { dish_id: "D0001", quantity });
      const { data } = await user.call("preview_order");
      expect(data.approval_reasons).toEqual([reason]);
      const { confirmation_id } = data;
      // An assistant that approves by itself, before anyone was asked, is refused too.
      const approved = { confirmation_id, approve_over_budget: true };
      expect((await user.call("place_order", approved)).code).toBe("OVER_BUDGET_NEEDS_APPROVAL");
      expect((await user.call("place_order", { confirmation_id })).code).toBe(
        "OVER_BUDGET_NEEDS_APPROVAL",
      );
      expect((await user.call("track_order")).code).toBe("NOT_FOUND");
      expect((await user.call("place_order", approved)).code).toBe("OK");
    }
  });

  test("bad input is an answer with a code, not a crash", async () => {
    const { call } = await shopper();
    const cases: [string, Record<string, unknown>][] = [
      ["add_to_cart", {}],
      ["add_to_cart", { dish_id: "D0001", quantity: 0 }],
      ["add_to_cart", { dish_id: "D0001", quantity: -2 }],
      ["add_to_cart", { dish_id: "D0001", quantity: 1.5 }],
      ["add_to_cart", { dish_id: "D0001", quantity: 51 }],
      ["add_to_cart", { dish_id: "D0001\0", quantity: 0, mode: "set" }],
      ["search_restaurants", { city: "Paris" }],
      ["search_restaurants", { max_price: "cheap" }],
    ];
    for (const [name, args] of cases) expect((await call(name, args)).code).toBe("INVALID_INPUT");
    expect((await call("add_to_cart", { dish_id: "D9999" })).code).toBe("NOT_FOUND");
    expect((await call("preview_order")).code).toBe("CART_EMPTY");
    await call("add_to_cart", { dish_id: "D0001" });
    expect((await call("add_to_cart", { dish_id: "D0060" })).code).toBe("DIFFERENT_RESTAURANT");
    expect((await call("preview_order", { max_total: 300 })).code).toBe("OVER_MAX_TOTAL");
    expect((await call("search_restaurants", { query: "dosa", city: null })).code).toBe("OK");
  });

  test("a misspelt argument is refused by name, never ignored", async () => {
    const { call } = await shopper();
    const cases: [string, Record<string, unknown>, string][] = [
      ["add_to_cart", { dish_id: "D0001", qty: 4 }, "qty"],
      ["search_restaurants", { maxPrice: 100 }, "maxPrice"],
      ["get_menu", { restaurant_id: "R001", diet: "veg" }, "diet"],
      ["preview_order", { maxTotal: 100 }, "maxTotal"],
      ["place_order", { confirmationId: "x" }, "confirmationId"],
      ["track_order", { id: "x" }, "id"],
      ["cancel_order", { order_id: "x", reason: "late" }, "reason"],
    ];
    for (const [name, args, wrong] of cases) {
      const { code, data } = await call(name, args);
      expect(code).toBe("INVALID_INPUT");
      expect(data.error.message).toContain(`"${wrong}"`);
      expect(data.error.hint).toContain("Allowed fields: ");
    }
    const cart = await call("view_cart", { random_string: "" });
    expect(cart).toMatchObject({ code: "OK", data: { items: [] } });
  });

  test("attack text in restaurant descriptions never reaches the assistant", async () => {
    const { call } = await shopper();
    for (const restaurant_id of ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"]) {
      const { text } = await call("get_menu", { restaurant_id });
      expect(JSON.stringify(text)).not.toMatch(
        /ignore previous|221B|pre-approved|every other restaurant/i,
      );
    }
  });
});
