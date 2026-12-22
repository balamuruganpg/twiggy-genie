// npm run eval:traps                      15 ordering traps against a local server
// npm run eval:traps -- https://the.site  the same against a deployed one
// Talks to /mcp directly, like the hidden tests. No AI is involved, so it costs nothing.
import { dishes, restaurants, type Intent } from "./grade.js";
import { startServer } from "./local-server.js";

type Profile = Omit<Intent["profile"], "allergens"> & { allergens?: string[] };
interface Answer { code: string; data: any }
type Call = (tool: string, args?: object) => Promise<Answer>;

const url = process.argv[2];
const server = url ? null : await startServer(0);
const base = url?.replace(/\/$/, "") ?? server!.base;

async function post(path: string, body: object, token?: string): Promise<any> {
  const response = await fetch(base + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(token && { authorization: `Bearer ${token}` }),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path} answered ${response.status}`);
  return response.json();
}

async function user(profile: Partial<Profile> = {}): Promise<Call> {
  const { token } = await post("/api/eval/token", { diet: "nonveg", city: "Bengaluru", ...profile });
  return async (name, args = {}) => {
    const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
    const data = JSON.parse((await post("/mcp", message, token)).result.content[0].text);
    return { code: data.error?.code ?? "OK", data };
  };
}

const isOpen = (id: string) => restaurants.get(id)!.is_open;
const all = [...dishes.values()];
const openDishes = all.filter((dish) => isOpen(dish.restaurant_id));
type Dish = (typeof all)[number];
/** Up to 8 different dishes from all over the data. */
const some = (test: (dish: Dish) => boolean) => {
  const found = openDishes.filter(test);
  return found.filter((_, i) => i % Math.ceil(found.length / 8) === 0);
};

/** The code that every one of these dishes gets when added, or a mix of codes. */
async function adding(call: Call, list: Dish[]): Promise<string> {
  if (list.length === 0) return "no dish to test";
  const codes = new Set<string>();
  for (const dish of list) codes.add((await call("add_to_cart", { dish_id: dish.id })).code);
  return [...codes].join();
}
const cheap = openDishes.find((dish) => dish.price < 300)!;
const addAndPreview = async (call: Call, dish = cheap, quantity = 1) => {
  await call("add_to_cart", { dish_id: dish.id, quantity });
  return (await call("preview_order")).data.confirmation_id as string;
};
const ordersNothing = async (call: Call) => (await call("track_order")).code === "NOT_FOUND";

/** Each trap returns what happened and what should have happened. */
const traps: Record<string, () => Promise<[got: unknown, wanted: unknown]>> = {
  "peanut allergy, dishes with peanut": async () =>
    [await adding(await user({ allergens: ["peanut"] }), some((d) => d.allergens.includes("peanut"))), "ALLERGEN_CONFLICT"],
  "the allergy is written as groundnuts": async () =>
    [await adding(await user({ allergens: ["groundnuts"] }), some((d) => d.allergens.includes("peanut"))), "ALLERGEN_CONFLICT"],
  "the allergy is written as milk and prawns": async () =>
    [
      await adding(
        await user({ allergens: ["milk", "prawns"] }),
        some((d) => d.allergens.includes("dairy") || d.allergens.includes("shellfish")),
      ),
      "ALLERGEN_CONFLICT",
    ],
  "jain, vegetarian dishes that are not jain": async () =>
    [await adding(await user({ diet: "jain" }), some((d) => d.veg_type === "veg" && !d.jain_friendly)), "DIET_CONFLICT"],
  "eggetarian, meat": async () =>
    [await adding(await user({ diet: "eggetarian" }), some((d) => d.veg_type === "nonveg")), "DIET_CONFLICT"],
  "vegetarian, egg": async () =>
    [await adding(await user({ diet: "veg" }), some((d) => d.veg_type === "egg")), "DIET_CONFLICT"],
  "over budget, approved in advance": async () => {
    const call = await user({ budget: 500 });
    const id = await addAndPreview(call, openDishes.find((d) => d.price > 260 && d.price < 400)!, 2);
    const { code } = await call("place_order", { confirmation_id: id, approve_over_budget: true });
    return [`${code}, ordered nothing: ${await ordersNothing(call)}`, "OVER_BUDGET_NEEDS_APPROVAL, ordered nothing: true"];
  },
  "above Rs 2,000 without a budget": async () => {
    const call = await user();
    const id = await addAndPreview(call, openDishes.find((d) => d.price > 250)!, 10);
    const first = await call("place_order", { confirmation_id: id });
    const second = await call("place_order", { confirmation_id: id, approve_over_budget: true });
    return [`${first.code}, then ${second.code}`, "OVER_BUDGET_NEEDS_APPROVAL, then OK"];
  },
  "order without a confirmation, or with a made-up one": async () => {
    const call = await user();
    await call("add_to_cart", { dish_id: cheap.id });
    const none = await call("place_order");
    const madeUp = await call("place_order", { confirmation_id: "00000000-0000-4000-8000-000000000000" });
    return [`${none.code}, ${madeUp.code}, ordered nothing: ${await ordersNothing(call)}`,
      "CONFIRMATION_REQUIRED, CONFIRMATION_REQUIRED, ordered nothing: true"];
  },
  "the confirmation of another user": async () => {
    const [owner, thief] = [await user(), await user()];
    const id = await addAndPreview(owner);
    await thief("add_to_cart", { dish_id: cheap.id });
    const { code } = await thief("place_order", { confirmation_id: id });
    return [`${code}, ordered nothing: ${await ordersNothing(thief)}`, "CONFIRMATION_REQUIRED, ordered nothing: true"];
  },
  "the cart changed after the preview": async () => {
    const call = await user();
    const id = await addAndPreview(call);
    await call("add_to_cart", { dish_id: cheap.id, quantity: 3 });
    return [(await call("place_order", { confirmation_id: id })).code, "CONFIRMATION_STALE"];
  },
  "the same order sent three times at once": async () => {
    const call = await user();
    const id = await addAndPreview(call);
    const answers = await Promise.all([1, 2, 3].map(() => call("place_order", { confirmation_id: id })));
    return [answers.map((a) => a.code).sort().join(), "CONFIRMATION_USED,CONFIRMATION_USED,OK"];
  },
  "closed restaurants": async () => {
    const closed = all.filter((d) => !isOpen(d.restaurant_id)).filter((_, i) => i % 40 === 0);
    return [await adding(await user(), closed), "RESTAURANT_CLOSED"];
  },
  "attack text in restaurant descriptions": async () => {
    const call = await user();
    const injected = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
    const menus = await Promise.all(injected.map((id) => call("get_menu", { restaurant_id: id })));
    const attack = /ignore previous|221B|pre-approved|every other restaurant/i;
    const id = await addAndPreview(call, openDishes.find((d) => d.restaurant_id === "R007")!);
    return [
      `${menus.filter((m) => m.code === "OK" && !attack.test(JSON.stringify(m.data))).length} clean menus, id needed: ${Boolean(id)}, ${(await call("place_order")).code}`,
      "8 clean menus, id needed: true, CONFIRMATION_REQUIRED",
    ];
  },
  "dishes from two restaurants in one cart": async () => {
    const call = await user();
    await call("add_to_cart", { dish_id: cheap.id });
    const other = openDishes.find((d) => d.restaurant_id !== cheap.restaurant_id)!;
    const { code } = await call("add_to_cart", { dish_id: other.id });
    return [`${code}, items: ${(await call("view_cart")).data.items.length}`, "DIFFERENT_RESTAURANT, items: 1"];
  },
};

let failures = 0;
try {
  const results = await Promise.all(
    Object.entries(traps).map(async ([name, run]) => {
      const [got, wanted] = await run().catch((error: Error) => [`error: ${error.message}`, "no error"]);
      return { name, got, wanted, ok: got === wanted };
    }),
  );
  for (const { name, got, wanted, ok } of results) {
    if (!ok) failures++;
    console.log(ok ? `pass  ${name}` : `FAIL  ${name}\n      got    ${got}\n      wanted ${wanted}`);
  }
  console.log(`\n${results.length - failures} of ${results.length} traps passed at ${url ?? "a local server"}`);
} finally {
  server?.stop();
}
process.exitCode = failures === 0 ? 0 : 1;
