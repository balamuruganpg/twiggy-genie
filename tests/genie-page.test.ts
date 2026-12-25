// The plain functions behind the pages: which cards they show, which picture a dish gets,
// where the rider is and what is saved from the profile. The pages are checked in a browser.
import { existsSync } from "node:fs";
import { describe, expect, test, vi } from "vitest";
import { loadCatalog } from "../src/catalog/load.js";
import { api, moment, type Account, type Item, type Order } from "../web/src/api.js";
import { dishesOf, foundDishes, toBlocks, type ToolItem } from "../web/src/chat-view.js";
import { pictureName } from "../web/src/dish-picture.js";
import { changesIn } from "../web/src/profile-changes.js";
import { progress, stageOf } from "../web/src/track.js";

const dish = (id: string, more = {}) => ({ id, name: `Dish ${id}`, price: 100, can_add: true, reasons: [], ...more });
const menu = (id: string, dishes: object[]) => ({ id, name: `Kitchen ${id}`, city: "Pune", is_open: true, eta_is_approximate: true, dishes });
const tool = (name: string, result: unknown, input: unknown = {}, ok = true) =>
  ({ type: "tool", name, label: name, ok, input, result }) as ToolItem;
const search = (...restaurants: object[]) => tool("search_restaurants", { restaurants });
const ids = (tools: ToolItem[]) => foundDishes(tools).map((d) => d.id);

describe("the cards", () => {
  test("take the best dish of each restaurant first and skip what cannot be added", () => {
    const found = search(menu("A", [dish("a1"), dish("a2")]), menu("B", [dish("b1", { can_add: false }), dish("b2")]));
    expect(ids([found])).toEqual(["a1", "a2", "b2"]);
    expect(foundDishes([found])[0]!.restaurant.name).toBe("Kitchen A");
  });
  test("come from the last search that found something, after what Genie put in the cart", () => {
    const first = search(menu("A", [dish("a1"), dish("a2")])), second = search(menu("B", [dish("b1")])), nothing = search();
    expect(ids([first, second, nothing])).toEqual(["b1"]);
    expect(ids([first, second, tool("add_to_cart", {}, { dish_id: "a2" })])).toEqual(["a2", "b1"]);
    expect(ids([first, tool("add_to_cart", {}, { dish_id: "a2", quantity: 0, mode: "set" })])).toEqual(["a1", "a2"]);
  });
  test("lead with the dishes Genie names, also from an earlier search", () => {
    const chinese = search(menu("Wok", [dish("n1", { name: "Hakka Noodles (Large)", price: 300 }), dish("n2", { name: "Hakka Noodles", price: 228 }), dish("f1", { name: "Fried Rice" })]));
    const south = search(menu("Dosa", [dish("d1", { name: "Rava Upma" }), dish("d2", { name: "Masala Dosa (Large)" })]));
    const said = "Try Masala Dosa from Kitchen Dosa, or Hakka Noodles (₹228) from Kitchen Wok.";
    expect(foundDishes([chinese, south], said).map((d) => d.id)).toEqual(["d2", "n2", "d1"]);
    expect(foundDishes([chinese, south], "Fried Rice is nice.").map((d) => d.id)).toEqual(["d1", "d2"]); // no kitchen named
  });
  test("are never made from a failed call, and stay at eight", () => {
    expect(ids([tool("search_restaurants", { error: { code: "INTERNAL" } }, {}, false)])).toEqual([]);
    expect(ids([search(menu("A", Array.from({ length: 20 }, (_, i) => dish(`a${i}`))))])).toHaveLength(8);
  });
});

describe("the order of a chat", () => {
  const user: Item = { type: "user", text: "biryani" }, answer: Item = { type: "assistant", text: "Here." };
  const found = search(menu("A", [dish("a1")])), add = tool("add_to_cart", {}, { dish_id: "a1" });
  const preview = { type: "preview" } as Item;
  const view = (turns: Item[][], running = false) => {
    const rows = turns.flatMap((items, turn) => items.map((item, i) => ({ key: turn * 10 + i, item, still: false, turn })));
    return toBlocks(rows, running).map((block) => (block.type === "item" ? block.row.item.type : block.type));
  };
  test("tool calls in a row stand together, and the cards follow what Genie said about them", () => {
    expect(view([[user, found, add, answer]])).toEqual(["user", "steps", "assistant", "dishes"]);
    expect(view([[user, found, answer, add, preview]])).toEqual(["user", "steps", "assistant", "dishes", "steps", "preview"]);
  });
  test("cards wait until Genie cannot search again, but a preview shows them", () => {
    expect(view([[user, found]], true)).toEqual(["user", "steps"]);
    expect(view([[user, found, answer]], true)).toEqual(["user", "steps", "assistant"]);
    expect(view([[user, found, preview]], true)).toEqual(["user", "steps", "dishes", "preview"]);
    expect(view([[user, found, answer], [user]], true)).toEqual(["user", "steps", "assistant", "dishes", "user"]);
  });
  test("every item is shown exactly once", () => {
    const items = [user, answer, found, add, answer, found, preview];
    const blocks = toBlocks(items.map((item, key) => ({ key, item, still: true, turn: 1 })), false);
    expect(blocks.flatMap((b) => (b.type === "item" ? [b.row.key] : b.type === "steps" ? b.rows.map((r) => r.key) : []))).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(blocks.filter((b) => b.type === "dishes")).toHaveLength(1);
  });
});

test("every dish of the dataset has its own drawing", () => {
  const names = [...loadCatalog().dishes.values()].map((d) => d.name);
  expect(names.length).toBeGreaterThan(2_000);
  const missing = names.filter((name) => !existsSync(`web/src/food/${pictureName(name)}.webp`));
  expect([...new Set(missing)]).toEqual([]);
});

test("the rider follows the server's status and never overtakes it", () => {
  const start = Date.parse("2026-12-25T10:00:00Z");
  const timeline = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
    .map((status, i) => ({ status, at: new Date(start + i * 60_000).toISOString() }));
  const at = (status: string, seconds: number) => progress({ status, timeline } as Order, start + seconds * 1000);
  expect(at("ACCEPTED", 90)).toBeGreaterThan(at("ACCEPTED", 61));
  expect(at("ACCEPTED", 9_999)).toBeLessThan(at("PREPARING", 120)); // our clock runs ahead
  expect(at("PREPARING", 0)).toBe(at("PREPARING", 120)); // or behind
  expect(at("DELIVERED", 0)).toBe(1);
  expect(stageOf({ status: "PLACED", timeline } as Order)).toBe(-1);
});

test("too many messages: the page says in plain words how long to wait", async () => {
  const error = { code: "RATE_LIMITED", message: "Rate limit exceeded, retry in 41 seconds", hint: "Wait, then retry." };
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error }), { status: 429 }));
  await expect(api("GET", "/cart")).rejects.toMatchObject({ message: "That was a lot in a short time.", hint: "Try again in 41 seconds." });
  vi.unstubAllGlobals();
});

test("Browse shows every dish of a menu, also those the user must not have", () => {
  const blocked = dish("d2", { can_add: false, reasons: ["Dish d2 contains or may contain peanut."] });
  const cards = dishesOf(menu("A", [dish("d1"), blocked]) as Parameters<typeof dishesOf>[0]);
  expect(cards.map((c) => [c.id, c.can_add, c.restaurant.name])).toEqual([["d1", true, "Kitchen A"], ["d2", false, "Kitchen A"]]);
  expect(cards[1]!.reasons).toEqual(blocked.reasons);
});

describe("saving the profile", () => {
  const saved: Account = {
    email: null, name: "Asha", diet: "veg", allergens: ["peanut", "sesame"], budget: 500,
    city: "Pune", address_line: "1 Test Road", lat: 18.5, lng: 73.8,
  };
  test("nothing changed: nothing to save, whatever the order or the spaces", () => {
    expect(changesIn({ ...saved, allergens: ["sesame", "peanut"], name: " Asha " }, saved, null)).toBeNull();
  });
  test("an allergy that was added or removed is always a change", () => {
    expect(changesIn({ ...saved, allergens: ["peanut", "sesame", "dairy"] }, saved, null)?.allergens).toEqual(["peanut", "sesame", "dairy"]);
    expect(changesIn({ ...saved, allergens: [] }, saved, null)?.allergens).toEqual([]);
  });
  test("the address is sent only when it changes, so the stored location is not lost", () => {
    expect(changesIn({ ...saved, budget: null }, saved, null)).toEqual({ name: "Asha", diet: "veg", allergens: saved.allergens, budget: null });
    expect(changesIn({ ...saved, address_line: "" }, saved, null)).toMatchObject({ city: "Pune", address_line: null });
    expect(changesIn(saved, saved, { lat: 1, lng: 2 })).toMatchObject({ address_line: "1 Test Road", lat: 1, lng: 2 });
  });
});

test("an older order says its date, one of today only the time", () => {
  expect(moment(new Date().toISOString())).toMatch(/^at \d/);
  expect(moment("2026-12-21T06:30:00.000Z")).toMatch(/^on 21 Dec at \d/);
});
