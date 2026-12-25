// The parts of the web page that are plain functions. No browser and no database.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { buildApp } from "../src/app.js";
import type { Context } from "../src/domain/context.js";
import type { Cart } from "../web/src/api.js";
import { withChanges, type NewDish } from "../web/src/cart-view.js";
import { createDraft } from "../web/src/draft.js";
import { inRupees, money } from "../web/src/rupees.js";
import { firstSentence, setups } from "../web/src/mcp-setup.js";

test.each([
  ["Reply yes to place this order for Rs 231.", "Reply yes to place this order for ₹231."],
  ["The total is Rs 2,280, above Rs 2,000.", "The total is ₹2,280, above ₹2,000."],
  ["about Rs.300 or Rs300", "about ₹300 or ₹300"],
  ["still being written: Rs ", "still being written: ₹"],
  ["Open 10 hrs 30, Mrs 5, RsVP", "Open 10 hrs 30, Mrs 5, RsVP"], // not amounts
])("amounts are shown with ₹: %s", (from, to) => {
  expect(inRupees(from)).toBe(to);
});

test("money uses Indian grouping", () => {
  expect(money(1234567.5)).toBe("₹12,34,567.5");
});

const kitchen: NewDish["restaurant"] = { id: "R1", name: "Kitchen", city: "Mumbai", is_open: true };
const dosa: NewDish = { id: "D2", name: "Dosa", price: 99.5, restaurant: kitchen };
const cart = {
  restaurant: kitchen,
  items: [{ dish_id: "D3", name: "Idli", quantity: 1, unit_price: 40, line_total: 40 }],
  total: 40, eta_minutes: 30, eta_is_approximate: true, warnings: [],
} as Cart;
const empty = { ...cart, restaurant: null, items: [], total: 0, eta_minutes: null } as Cart;
const lines = (c: Cart) => c.items.map((i) => [i.dish_id, i.quantity, i.line_total]);

test("a tap changes the cart on screen before the server answers", () => {
  const more = withChanges(cart, new Map([["D3", { quantity: 3 }]]));
  expect([lines(more), more.total]).toEqual([[["D3", 3, 120]], 120]);
  const added = withChanges(cart, new Map([["D2", { quantity: 2, dish: dosa }]]));
  expect([lines(added), added.total]).toEqual([[["D2", 2, 199], ["D3", 1, 40]], 239]); // in the server's order
  expect(withChanges(empty, new Map([["D2", { quantity: 1, dish: dosa }]])).restaurant).toEqual(kitchen);
  expect(withChanges(cart, new Map([["D3", { quantity: 0 }]]))).toMatchObject({ restaurant: null, items: [], total: 0 });
  expect(withChanges(cart, new Map())).toBe(cart); // nothing to redraw
});

test("a dish the server will refuse is not shown in the cart", () => {
  const elsewhere = { ...dosa, restaurant: { ...kitchen, id: "R9" } };
  expect(lines(withChanges(cart, new Map([["D2", { quantity: 1, dish: elsewhere }]])))).toEqual([["D3", 1, 40]]);
});

// Browsers call these once per frame. Here a test decides when a frame happens.
let frames: (() => void)[] = [];
beforeEach(() => {
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
});
afterEach(() => vi.unstubAllGlobals());

test("a streamed reply redraws once per frame, loses nothing and never shows half an emoji", () => {
  const draft = createDraft();
  const seen: string[] = [];
  draft.subscribe(() => seen.push(draft.text()));
  for (const piece of ["Spicy ", "🌶️🌶️🌶️ ", "dosa ", "for ₹99"]) draft.add(piece);
  expect(seen).toEqual([]); // many pieces, but no redraw before the next frame
  while (frames.length > 0) frames.shift()!();
  expect(seen.at(-1)).toBe("Spicy 🌶️🌶️🌶️ dosa for ₹99");
  expect(seen.some((text) => /[\uD800-\uDBFF]$/.test(text))).toBe(false);
  draft.add("more");
  draft.clear();
  expect([draft.text(), draft.isShown(), frames]).toEqual(["", false, []]);
});

test("scripts are sent compressed, and early requests only for somebody with a login cookie", async () => {
  const webRoot = mkdtempSync(join(tmpdir(), "twiggy-web-"));
  mkdirSync(join(webRoot, "assets"));
  for (const [name, text] of [["index.html", "<p>page</p>"], ["assets/a.js", "plain"], ["assets/a.js.br", "small"]] as const) {
    writeFileSync(join(webRoot, name), text);
  }
  const app = await buildApp({} as Context, { webRoot }); // no route below uses the database
  const script = await app.inject({ url: "/assets/a.js", headers: { "accept-encoding": "gzip, br" } });
  expect(script.headers).toMatchObject({ "content-encoding": "br", "cache-control": "public, max-age=31536000, immutable" });
  expect(script.headers["content-type"]).toContain("javascript");
  expect((await app.inject({ url: "/assets/a.js" })).body).toBe("plain"); // for a client that cannot unpack it
  expect((await app.inject({ url: "/" })).headers.link).toBeUndefined();
  const known = await app.inject({ url: "/", cookies: { twiggy_session: "x" } });
  expect(known.headers.link).toContain("</api/cart>; rel=preload; as=fetch; crossorigin");
  await app.close();
});

test("the MCP setup holds the address and the token, and Cursor's part is valid JSON", () => {
  const [claude, cursor] = setups("https://twiggy.example/mcp", "twg_abc");
  expect(claude!.text).toBe(
    'claude mcp add --transport http twiggy https://twiggy.example/mcp --header "Authorization: Bearer twg_abc"',
  );
  expect(JSON.parse(cursor!.text)).toEqual({
    mcpServers: { twiggy: { url: "https://twiggy.example/mcp", headers: { Authorization: "Bearer twg_abc" } } },
  });
  expect(firstSentence("Check the cart. Orders nothing.")).toBe("Check the cart.");
});
