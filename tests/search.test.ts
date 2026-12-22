import { expect, test } from "vitest";
import { loadCatalog, type Dish } from "../src/catalog/load.js";
import { findConflicts, unverifiedAllergens } from "../src/domain/guardrails.js";
import { getMenu, searchRestaurants, type Shopper } from "../src/domain/search.js";
import { CITIES, type City, type Diet } from "../src/constants.js";

const catalog = loadCatalog();
const shopper = (over: Partial<Shopper> = {}): Shopper => ({
  diet: "nonveg", allergens: [], city: "Bengaluru", lat: null, lng: null, ...over,
});
const all = [...catalog.dishes.values()];
const allowed = (diet: Diet) =>
  all.filter((d) => findConflicts({ diet, allergens: [] }, d).length === 0);

test("diets follow the dataset fields", () => {
  expect(allowed("nonveg")).toHaveLength(3000);
  expect(allowed("eggetarian")).toHaveLength(2225); // 2032 veg + 193 egg
  expect(allowed("veg")).toHaveLength(2032);
  expect(allowed("jain")).toHaveLength(768);
});

test("every listed allergen is caught", () => {
  for (const dish of all) {
    for (const allergen of dish.allergens) {
      const found = findConflicts({ diet: "nonveg", allergens: [allergen] }, dish);
      expect(found.map((c) => c.code)).toEqual(["ALLERGEN_CONFLICT"]);
    }
  }
});

test("an allergen outside the dataset blocks by name and is reported as unverified", () => {
  const profile = { diet: "nonveg" as const, allergens: ["fish", "peanut"] };
  const fish = all.find((d) => d.name.startsWith("Fish Fry")) as Dish;
  const dosa = catalog.dishes.get("D0001") as Dish;
  expect(findConflicts(profile, fish)).toHaveLength(1);
  expect(findConflicts(profile, dosa)).toEqual([]);
  expect(unverifiedAllergens(profile)).toEqual(["fish"]);
});

test("each filter holds alone, and all of them hold together", () => {
  const f = {
    cuisine: "south indian", veg: true, minPricePaise: 10_000, maxPricePaise: 30_000,
    minRating: 3.5, maxEtaMinutes: 60, minSpice: 1, maxSpice: 4, limit: 20,
  };
  const holds = {
    cuisine: (v: Row) => v.r.cuisine === "South Indian",
    veg: (v: Row) => v.d.vegType === "veg",
    minPricePaise: (v: Row) => v.d.pricePaise >= 10_000,
    maxPricePaise: (v: Row) => v.d.pricePaise <= 30_000,
    minRating: (v: Row) => v.r.rating >= 3.5,
    maxEtaMinutes: (v: Row) => v.eta <= 60,
    minSpice: (v: Row) => v.d.spiceLevel >= 1,
    maxSpice: (v: Row) => v.d.spiceLevel <= 4,
  };
  type Row = ReturnType<typeof rows>[number];
  const rows = (filters: object) =>
    searchRestaurants(catalog, shopper(), { ...filters, limit: 20 }).results.flatMap((v) =>
      v.dishes.map((x) => ({ r: v.restaurant, d: x.dish, eta: x.etaMinutes })),
    );
  const everything = rows({});
  expect(everything).toHaveLength(500); // 20 restaurants x 25 dishes
  for (const [name, check] of Object.entries(holds)) {
    const found = rows({ [name]: f[name as keyof typeof f] });
    // Same rows as filtering by hand: nothing wrong kept, nothing right lost.
    expect(found.map((x) => x.d.id).sort()).toEqual(
      everything.filter(check).map((x) => x.d.id).sort(),
    );
  }
  const together = rows(f);
  expect(together.length).toBeGreaterThan(0);
  expect(together.map((x) => x.d.id).sort()).toEqual(
    everything.filter((v) => Object.values(holds).every((c) => c(v))).map((x) => x.d.id).sort(),
  );
});

test("sample intent 1: spicy, veg, no peanuts, under Rs 300", () => {
  const me = shopper({ diet: "veg", allergens: ["peanut"] });
  const { results } = searchRestaurants(catalog, me, { minSpice: 3, maxPricePaise: 30_000 });
  const first = results[0]!;
  expect(first.restaurant.isOpen).toBe(true);
  expect(first.dishes[0]).toMatchObject({ safety: "safe", conflicts: [] });
});

test("safe dishes come before unsafe ones, which carry reasons", () => {
  const menu = getMenu(catalog, shopper({ diet: "jain" }), "R001")!;
  const flags = menu.dishes.map((d) => d.safety === "safe");
  expect(flags).toEqual([...flags].sort((a, b) => Number(b) - Number(a)));
  expect(flags).toContain(true);
  expect(menu.dishes.find((d) => d.safety === "conflict")!.conflicts.length).toBeGreaterThan(0);
  expect(getMenu(catalog, shopper(), "R999")).toBeNull();
});

test("closed restaurants are listed last", () => {
  const open = searchRestaurants(catalog, shopper(), { limit: 20 }).results.map(
    (v) => v.restaurant.isOpen,
  );
  expect(open).toContain(false);
  expect(open.lastIndexOf(true)).toBeLessThan(open.indexOf(false));
});

test("a restaurant that does not exist gives suggestions, not a substitute", () => {
  const found = searchRestaurants(catalog, shopper(), { query: "Spice House 7" });
  expect(found.results).toEqual([]);
  expect(found.similarNames.map((r) => r.name)).toContain("Spice House 64");
});

test("query copes with plurals", () => {
  const found = searchRestaurants(catalog, shopper({ city: "Mumbai" }), { query: "paneer biryanis" });
  const names = found.results.flatMap((v) => v.dishes.map((d) => d.dish.name));
  expect(names.length).toBeGreaterThan(0);
  expect(names.every((n) => /paneer biryani/i.test(n))).toBe(true);
});

test("does not mix words from the dish and the restaurant name", () => {
  // Delhi has no biryani, but it has Butter Chicken at places named "Biryani ...".
  const found = searchRestaurants(catalog, shopper({ city: "Delhi" }), { query: "chicken biryani" });
  expect(found.results).toEqual([]);
  expect(found.availableInCities).toEqual(["Mumbai", "Hyderabad", "Chennai"]);
});

test("a restaurant's name does not make its food match", () => {
  // Bengaluru has no biryani. "Biryani Express 31" is there, but it sells desserts.
  const me = shopper({ diet: "veg" });
  const found = searchRestaurants(catalog, me, { query: "biryani", veg: true, maxPricePaise: 30_000 });
  expect(found.results).toEqual([]);
  expect(found.similarNames).toEqual([]); // suggesting that name would mislead in the same way
  expect(found.availableInCities).toEqual(["Mumbai", "Hyderabad", "Chennai"]);
});

test.each(["biryani", "dosa", "chaat", "paneer", "masala"])("%s finds only that food, in every city", (query) => {
  for (const city of CITIES) {
    for (const { restaurant, dishes } of searchRestaurants(catalog, shopper({ city }), { query, limit: 20 }).results) {
      for (const { dish } of dishes) expect(`${dish.name} ${restaurant.cuisine}`.toLowerCase()).toContain(query);
    }
  }
});

test("every restaurant can still be found by its name", () => {
  for (const { id, name, city } of catalog.restaurants.values()) {
    const found = searchRestaurants(catalog, shopper({ city: city as City }), { query: name });
    expect(found.results.map((v) => v.restaurant.id)).toContain(id);
  }
});

test("never calls a dish safe when an allergen cannot be verified", () => {
  const menu = getMenu(catalog, shopper({ allergens: ["sesame"] }), "R001")!;
  expect(menu.unverifiedAllergens).toEqual(["sesame"]);
  expect(new Set(menu.dishes.map((d) => d.safety))).toEqual(new Set(["unverified"]));
});
