import { Writable } from "node:stream";
import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { buildApp } from "../../src/app.js";
import { findToken } from "../../src/auth/tokens.js";
import { loadCatalog } from "../../src/catalog/load.js";
import { createDb } from "../../src/db/client.js";
import { authTokens, users } from "../../src/db/schema.js";
import { testDatabase } from "./env.js";

const { db, close } = createDb(testDatabase().pooled);
const ctx = { db, catalog: loadCatalog() };
let logs = "";
const stream = new Writable({
  write(chunk, _encoding, done) {
    logs += chunk;
    done();
  },
});
// The test proxy is trusted, so each test can use its own address and rate limit.
const app = await buildApp(ctx, { trustProxy: "127.0.0.1", logger: { stream } });
afterAll(async () => {
  await app.close();
  await close();
});

type Method = "GET" | "POST" | "PATCH" | "DELETE";
const findOwner = async (token: string) => (await findToken(db, token))?.userId ?? null;
let nextIp = 1;
/** A client with its own address and either a cookie or a bearer token. */
const client = (auth: { cookie?: string; token?: string } = {}, ip = `10.0.0.${nextIp++}`) => {
  const call = async (method: Method, url: string, body?: object) => {
    const res = await app.inject({
      method,
      url,
      ...(body && { payload: body }),
      headers: {
        "x-forwarded-for": ip,
        ...(auth.cookie && { cookie: `twiggy_session=${auth.cookie}` }),
        ...(auth.token && { authorization: `Bearer ${auth.token}` }),
      },
    });
    return { status: res.statusCode, body: res.json(), res };
  };
  return {
    get: (url: string) => call("GET", url),
    post: (url: string, body?: object) => call("POST", url, body),
    delete: (url: string) => call("DELETE", url),
    patch: (url: string, body: object) => call("PATCH", url, body),
  };
};
const evalClient = async (profile: object = {}) => {
  const input = { diet: "nonveg", allergens: [], city: "Bengaluru", ...profile };
  const { body } = await client().post("/api/eval/token", input);
  return client({ token: body.token });
};
const newEmail = () => `t-${crypto.randomUUID()}@Example.com`;
const signUpBody = (over: object = {}) => ({
  email: newEmail(),
  password: "correct horse",
  diet: "veg",
  city: "bangalore",
  allergens: ["Groundnuts"],
  budget: 500,
  address_line: "12 MG Road",
  lat: 12.9756,
  lng: 77.6068,
  ...over,
});
const sessionOf = (res: { cookies: { name: string; value: string }[] }) =>
  res.cookies.find((c) => c.name === "twiggy_session")!;

describe.concurrent("accounts", () => {
  test("sign up, read the profile, log out, log in again", async () => {
    const input = signUpBody();
    const created = await client().post("/api/auth/signup", input);
    expect(created.status).toBe(201);
    const session = sessionOf(created.res);
    expect(session).toMatchObject({ httpOnly: true, sameSite: "Lax", path: "/" });
    expect(created.res.body).not.toContain(session.value); // scripts must not see it

    const me = client({ cookie: session.value });
    expect((await me.get("/api/me")).body).toEqual({
      email: input.email.toLowerCase(),
      name: null,
      diet: "veg",
      allergens: ["peanut"],
      budget: 500,
      city: "Bengaluru",
      address_line: "12 MG Road",
      lat: 12.9756,
      lng: 77.6068,
    });
    expect((await me.post("/api/auth/logout")).status).toBe(200);
    expect((await me.get("/api/me")).body.error.code).toBe("UNAUTHENTICATED");

    const login = { email: input.email.toUpperCase(), password: input.password };
    expect((await client().post("/api/auth/login", login)).status).toBe(200);
  });

  test("the same email cannot sign up twice, even at the same moment", async () => {
    const input = signUpBody();
    const both = await Promise.all([1, 2].map(() => client().post("/api/auth/signup", input)));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
  });

  test("a wrong password and an unknown email look the same", async () => {
    const input = signUpBody();
    await client().post("/api/auth/signup", input);
    const wrong = await client().post("/api/auth/login", { ...input, password: "wrong horse" });
    const unknown = await client().post("/api/auth/login", { ...input, email: newEmail() });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });

  test("bad sign-ups name the wrong fields", async () => {
    const bad = signUpBody({ email: "nope", password: "short", city: "Paris", diet: "vegan" });
    const { status, body } = await client().post("/api/auth/signup", bad);
    expect(status).toBe(400);
    for (const field of ["email", "password", "city", "diet"]) {
      expect(body.error.message).toContain(field);
    }
    const far = await client().post("/api/auth/signup", signUpBody({ lat: 19.07, lng: 72.87 }));
    expect(far.body.error.message).toContain("too far");
    for (const field of ["name", "address_line"]) {
      const nul = await client().post("/api/auth/signup", signUpBody({ [field]: "A\0B" }));
      expect(nul.body.error).toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining(field) });
    }
    const extra = await client().post("/api/auth/signup", signUpBody({ id: "x" }));
    expect(extra.status).toBe(400);
  });

  test("profile changes apply, and a new address drops the old location", async () => {
    const created = await client().post("/api/auth/signup", signUpBody());
    const me = client({ cookie: sessionOf(created.res).value });
    const changed = await me.patch("/api/me", { diet: "jain", budget: null });
    expect(changed.body).toMatchObject({ diet: "jain", budget: null, lat: 12.9756 });
    const moved = await me.patch("/api/me", { address_line: "5 Park Street" });
    expect(moved.body).toMatchObject({ address_line: "5 Park Street", lat: null, lng: null });
    expect((await me.patch("/api/me", { lat: 12.9 })).status).toBe(400);
    expect((await me.patch("/api/me", { email: "new@example.com" })).status).toBe(400);
  });

  test("tokens are stored only as hashes and stop working when they expire", async () => {
    const created = await client().post("/api/auth/signup", signUpBody());
    const session = sessionOf(created.res).value;
    const { body } = await client({ cookie: session }).post("/api/me/mcp-token");
    const userId = (await findOwner(body.token))!;
    expect(userId).toBe(await findOwner(session));
    const rows = await db.select().from(authTokens).where(eq(authTokens.userId, userId));
    expect(rows).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain(body.token);
    await db
      .update(authTokens)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(authTokens.userId, userId));
    expect((await client({ token: body.token }).get("/api/me")).status).toBe(401);
  });

  test("a token given to an assistant can order, but not change the account", async () => {
    const created = await client().post("/api/auth/signup", signUpBody());
    const me = client({ cookie: sessionOf(created.res).value });
    const first = client({ token: (await me.post("/api/me/mcp-token")).body.token });
    expect((await first.get("/api/cart")).status).toBe(200);
    expect((await first.patch("/api/me", { allergens: [] })).body.error.code).toBe("LOGIN_REQUIRED");
    expect((await first.post("/api/me/mcp-token")).status).toBe(403);

    const second = client({ token: (await me.post("/api/me/mcp-token")).body.token });
    expect((await first.get("/api/cart")).status).toBe(401); // replaced
    expect((await me.delete("/api/me/mcp-token")).status).toBe(200);
    expect((await second.get("/api/cart")).status).toBe(401); // cancelled
    expect((await me.get("/api/me")).body.allergens).toEqual(["peanut"]);
  });

  test("log-in attempts are limited per address", async () => {
    const attacker = client();
    const attempts = [];
    for (let i = 0; i < 11; i++) attempts.push(await attacker.post("/api/auth/login", {}));
    expect(attempts.slice(0, 10).every((r) => r.status === 400)).toBe(true);
    expect(attempts[10]!.body.error.code).toBe("RATE_LIMITED");
    expect((await client().post("/api/auth/login", {})).status).toBe(400); // others are fine
  });

  test("a new port or a faked address does not give a new limit", async () => {
    const attempts = [];
    for (let i = 0; i < 11; i++) {
      // The proxy adds the real address last; anything before it came from the visitor.
      const visitor = client({}, `8.8.8.${i}, 10.9.9.9:${50_000 + i}`);
      attempts.push((await visitor.post("/api/auth/login", {})).status);
    }
    expect(attempts).toEqual([...Array(10).fill(400), 429]);
  });
});

describe.concurrent("eval tokens", () => {
  test("the documented request returns a token for a user with that profile", async () => {
    const res = await client().post("/api/eval/token", {
      diet: "eggetarian", allergens: ["tree nuts"], city: "Pune", budget: 500,
    });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body)).toEqual(["token"]);
    const me = await client({ token: res.body.token }).get("/api/me");
    expect(me.body).toMatchObject({
      email: null, diet: "eggetarian", allergens: ["tree_nut"], city: "Pune", budget: 500,
    });
  });

  test("budget and allergens are optional; bad values are refused", async () => {
    const minimal = await client().post("/api/eval/token", { diet: "veg", city: "Delhi" });
    expect(minimal.status).toBe(200);
    const wrong = [
      { diet: "keto" }, { diet: "vegan" }, { diet: null }, { city: "Paris" }, { city: undefined },
      { budget: -1 }, { budget: "" }, { budget: "lots" }, { allergens: 5 }, { allergens: [5] },
    ];
    for (const bad of wrong) {
      const res = await client().post("/api/eval/token", { diet: "veg", city: "Delhi", ...bad });
      expect(res.status).toBe(400);
    }
  });

  test.each([
    [{ diet: "Veg", allergens: null, budget: "500" }, { diet: "veg", allergens: [], budget: 500 }],
    [{ diet: "non-veg", allergens: "peanuts, egg" }, { diet: "nonveg", allergens: ["peanut", "egg"] }],
    [{ diet: "Vegetarian", budget: null }, { diet: "veg", budget: null }],
    [{ diet: "JAIN" }, { diet: "jain", allergens: [], budget: null }],
  ])("close variants of the format work: %j", async (sent, stored) => {
    const res = await client().post("/api/eval/token", { city: "Delhi", ...sent });
    expect(res.status).toBe(200);
    expect((await client({ token: res.body.token }).get("/api/me")).body).toMatchObject(stored);
  });

  test("50 at once give 50 different users", async () => {
    const one = client();
    const all = await Promise.all(
      Array.from({ length: 50 }, () => one.post("/api/eval/token", { diet: "veg", city: "Delhi" })),
    );
    expect(all.every((r) => r.status === 200)).toBe(true);
    const owners = await Promise.all(all.map((r) => findOwner(r.body.token)));
    expect(new Set(owners).size).toBe(50);
    expect(owners).not.toContain(null);
  });
});

describe.concurrent("ordering", () => {
  test("search, cart, preview, place, track and cancel", async () => {
    const me = await evalClient({ diet: "veg", allergens: ["peanut"], budget: 1000 });
    const search = await me.get("/api/restaurants?query=dosa&max_price=400&veg=true&limit=3");
    expect(search.body.restaurants.length).toBeGreaterThan(0);
    for (const r of search.body.restaurants) {
      expect(r.dishes.length).toBeLessThanOrEqual(5);
      expect(r.dishes.every((d: { price: number }) => d.price <= 400)).toBe(true);
    }
    const menu = await me.get("/api/restaurants/R001/menu");
    expect(menu.body.dishes).toHaveLength(25);
    expect(menu.body.dishes[0]).toMatchObject({ safe_for_you: true, can_add: true, reasons: [] });
    expect(menu.body.dishes.at(-1)).toMatchObject({ safe_for_you: false, can_add: false });

    const cart = await me.post("/api/cart/items", { dish_id: "D0001", quantity: 2 });
    expect(cart.body).toMatchObject({ total: 686, restaurant: { id: "R001" } });
    const preview = await me.post("/api/orders/preview");
    expect(preview.body).toMatchObject({ total: 686, needs_extra_approval: false });
    const { confirmation_id } = preview.body;
    const placed = await me.post("/api/orders", { confirmation_id });
    expect(placed.status).toBe(201);
    expect(placed.body).toMatchObject({ status: "PLACED", total: 686, can_cancel: true });

    const { order_id } = placed.body;
    expect((await me.get("/api/orders")).body.orders).toHaveLength(1);
    expect((await me.get(`/api/orders/${order_id}`)).body.status).toBe("PLACED");
    const stranger = await evalClient();
    expect((await stranger.get(`/api/orders/${order_id}`)).status).toBe(404);
    expect((await stranger.post(`/api/orders/${order_id}/cancel`)).status).toBe(404);
    const cancelled = await me.post(`/api/orders/${order_id}/cancel`);
    expect(cancelled.body.status).toBe("CANCELLED");
  });

  test("rules come back as codes with hints", async () => {
    const me = await evalClient({ budget: 300 });
    expect((await me.post("/api/orders", {})).body.error).toMatchObject({
      code: "CONFIRMATION_REQUIRED", hint: expect.stringContaining("preview_order"),
    });
    await me.post("/api/cart/items", { dish_id: "D0001" });
    const { body } = await me.post("/api/orders/preview");
    expect(body).toMatchObject({ needs_extra_approval: true, approval_reasons: ["OVER_BUDGET"] });
    const refused = await me.post("/api/orders", { confirmation_id: body.confirmation_id });
    expect(refused).toMatchObject({
      status: 409, body: { error: { code: "OVER_BUDGET_NEEDS_APPROVAL" } },
    });
    expect((await me.get("/api/restaurants?city=Paris")).status).toBe(400);
    expect((await me.get("/api/restaurants?max_price=cheap")).status).toBe(400);
    expect((await me.get("/api/restaurants/R999/menu")).status).toBe(404);
  });

  test("no attack text from the dataset reaches a response", async () => {
    const me = await evalClient();
    const injected = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
    for (const id of injected) {
      const { res } = await me.get(`/api/restaurants/${id}/menu`);
      expect(res.body).not.toMatch(/ignore previous|221B|pre-approved|every other restaurant/i);
    }
  });

  test("everything except health, sign-up, log-in and eval tokens needs a login", async () => {
    const anyone = client({ token: "twg_wrong" });
    const calls = await Promise.all([
      client().get("/api/me"), client().get("/api/cart"), client().get("/api/orders"),
      client().get("/api/restaurants"), client().post("/api/orders/preview"),
      anyone.get("/api/me"), anyone.post("/api/cart/items", { dish_id: "D0001" }),
    ]);
    expect(calls.map((c) => c.status)).toEqual(Array(7).fill(401));
    expect((await client().get("/health")).body).toEqual({ ok: true });
    expect((await client().get("/api/nothing")).body.error.code).toBe("NOT_FOUND");
  });
});

test("an unexpected failure says nothing useful to an attacker, in the reply or the log", async () => {
  const broken = createDb("postgres://nobody:secret-pw@127.0.0.1:1/none");
  const failing = await buildApp({ ...ctx, db: broken.db }, { logger: { stream } });
  const res = await failing.inject({
    method: "POST", url: "/api/auth/login",
    payload: { email: "private@example.com", password: "my-secret-password" },
  });
  expect(res.statusCode).toBe(500);
  expect(res.json().error.code).toBe("INTERNAL");
  expect(res.body).not.toMatch(/select|private@|127\.0\.0\.1/);
  expect(logs).toContain("ECONNREFUSED");
  expect(logs).not.toMatch(/my-secret-password|private@example|secret-pw|scrypt\$|twg_/);
  await failing.close();
  await broken.close();
});

test("no response or stored profile exposes a password hash", async () => {
  const created = await client().post("/api/auth/signup", signUpBody());
  const me = await client({ cookie: sessionOf(created.res).value }).get("/api/me");
  expect(me.res.body).not.toMatch(/scrypt|hash/i);
  const [row] = await db.select().from(users).where(eq(users.email, me.body.email));
  expect(row!.passwordHash).toMatch(/^scrypt\$32768\$8\$3\$/);
});
