import { eq, sql } from "drizzle-orm";
import { afterAll, describe, expect, test } from "vitest";
import { loadCatalog, type Catalog } from "../../src/catalog/load.js";
import { createDb } from "../../src/db/client.js";
import { confirmations, orders, users } from "../../src/db/schema.js";
import { changeCart, viewCart } from "../../src/domain/cart.js";
import type { Context } from "../../src/domain/context.js";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "../../src/domain/orders.js";
import { DomainError } from "../../src/errors.js";
import { testDatabase } from "./env.js";

const { db, close } = createDb(testDatabase().pooled);
afterAll(close);
const catalog = loadCatalog();
const ctx: Context = { db, catalog };

type NewUser = Partial<typeof users.$inferInsert>;

const newUser = async (over: NewUser = {}) => {
  const [user] = await db
    .insert(users)
    .values({ diet: "nonveg", city: "Bengaluru", ...over })
    .returning({ id: users.id });
  return user!.id;
};
const updateUser = (id: string, over: NewUser) =>
  db.update(users).set(over).where(eq(users.id, id));

/** A private copy of the catalog in which one thing is different. */
const withCatalog = (change: (c: Catalog) => void): Context => {
  const copy = structuredClone(catalog);
  change(copy);
  return { db, catalog: copy };
};

/** "OK" or the error code. Anything that is not a DomainError still fails the test. */
const code = (work: Promise<unknown>): Promise<string> =>
  work.then(
    () => "OK",
    (e) => (e instanceof DomainError ? e.code : Promise.reject(e)),
  );

const add = (userId: string, dishId = "D0001", quantity = 1) =>
  changeCart(ctx, userId, { dishId, quantity });
const remove = (userId: string, dishId = "D0001") =>
  changeCart(ctx, userId, { dishId, quantity: 0, mode: "set" });

const readyToPlace = async (over: NewUser = {}, quantity = 1) => {
  const userId = await newUser(over);
  await add(userId, "D0001", quantity);
  const preview = await previewOrder(ctx, userId);
  return { userId, preview, confirmationId: preview.confirmationId };
};
const orderCount = (userId: string) => db.$count(orders, eq(orders.userId, userId));
const ageOrder = (id: string, minutes: number) =>
  db
    .update(orders)
    .set({ placedAt: sql`now() - make_interval(mins => ${minutes})` })
    .where(eq(orders.id, id));

const menu = catalog.restaurants.get("R001")!.dishes; // D0001: veg, not Jain, Rs 343
const peanutDish = menu.find((d) => d.allergens.includes("peanut"))!;
const meatDish = menu.find((d) => d.vegType === "nonveg")!;

describe.concurrent("cart", () => {
  test("add, make it two, swap, remove", async () => {
    const me = await newUser();
    expect((await add(me)).totalPaise).toBe(34_300);
    expect((await add(me)).lines[0]!.quantity).toBe(2);
    await changeCart(ctx, me, { dishId: "D0001", quantity: 3, mode: "set" });
    expect((await viewCart(ctx, me)).totalPaise).toBe(3 * 34_300);
    expect((await remove(me)).lines).toEqual([]);
    expect((await add(me, "D0002")).lines.map((l) => l.dish.id)).toEqual(["D0002"]);
  });

  test("one restaurant at a time, until the cart is empty", async () => {
    const me = await newUser();
    const other = [...catalog.dishes.values()].find(
      (d) => d.restaurantId !== "R001" && catalog.restaurants.get(d.restaurantId)!.isOpen,
    )!;
    await add(me);
    await add(me, "D0002");
    await remove(me, "D0002"); // D0001 is still there, so R001 still applies
    expect(await code(add(me, other.id))).toBe("DIFFERENT_RESTAURANT");
    await remove(me);
    expect(await code(add(me, other.id))).toBe("OK");
  });

  test("rejects unsafe, closed, unknown and out-of-range items", async () => {
    const closed = [...catalog.restaurants.values()].find((r) => !r.isOpen)!;
    const [veg, jain, allergic, anyone] = await Promise.all([
      newUser({ diet: "veg" }),
      newUser({ diet: "jain" }),
      newUser({ allergens: ["peanut"] }),
      newUser(),
    ]);
    expect(await code(add(veg, meatDish.id))).toBe("DIET_CONFLICT");
    expect(await code(add(jain))).toBe("DIET_CONFLICT");
    expect(await code(add(allergic, peanutDish.id))).toBe("ALLERGEN_CONFLICT");
    expect(await code(add(anyone, closed.dishes[0]!.id))).toBe("RESTAURANT_CLOSED");
    expect(await code(add(anyone, "D9999"))).toBe("NOT_FOUND");
    for (const quantity of [0, -1, 1.5, 51]) {
      expect(await code(add(anyone, "D0001", quantity))).toBe("INVALID_INPUT");
    }
    expect((await viewCart(ctx, anyone)).lines).toEqual([]);
  });

  test("simultaneous adds are all counted, and stop at the limit", async () => {
    const me = await newUser();
    await Promise.all(Array.from({ length: 5 }, () => add(me)));
    expect((await viewCart(ctx, me)).lines[0]!.quantity).toBe(5);
    expect(await code(add(me, "D0001", 46))).toBe("INVALID_INPUT");
  });

  test("warns about another city and an allergen we cannot verify", async () => {
    const me = await newUser({ city: "Pune", allergens: ["sesame"] });
    expect((await add(me)).warnings.join(" ")).toMatch(/sesame.*Bengaluru.*Pune/);
  });
});

describe.concurrent("confirmation", () => {
  test("a confirmed order is placed once and empties the cart", async () => {
    const { userId, confirmationId } = await readyToPlace({}, 2);
    const order = await placeOrder(ctx, userId, { confirmationId });
    expect(order).toMatchObject({ status: "PLACED", totalPaise: 68_600, canCancel: true });
    expect(order.items).toEqual([
      { dishId: "D0001", name: "Mysore Masala Dosa", unitPricePaise: 34_300, quantity: 2 },
    ]);
    expect((await viewCart(ctx, userId)).lines).toEqual([]);

    const again = await placeOrder(ctx, userId, { confirmationId }).catch((e) => e);
    expect(again).toMatchObject({ code: "CONFIRMATION_USED", details: { order_id: order.id } });
  });

  test("two simultaneous calls create one order", async () => {
    const { userId, confirmationId } = await readyToPlace();
    const place = () => code(placeOrder(ctx, userId, { confirmationId }));
    expect((await Promise.all([place(), place()])).sort()).toEqual(["CONFIRMATION_USED", "OK"]);
    expect(await orderCount(userId)).toBe(1);
  });

  test("missing, invented and other users' ids are refused", async () => {
    const [mine, theirs] = await Promise.all([readyToPlace(), readyToPlace()]);
    const ids = [undefined, "", "yes", crypto.randomUUID(), theirs.confirmationId];
    for (const confirmationId of ids) {
      expect(await code(placeOrder(ctx, mine.userId, { confirmationId }))).toBe(
        "CONFIRMATION_REQUIRED",
      );
    }
    expect(await orderCount(mine.userId)).toBe(0);
  });

  test("expires after 10 minutes", async () => {
    const { userId, confirmationId } = await readyToPlace();
    const thisOne = eq(confirmations.id, confirmationId);
    const [row] = await db.select().from(confirmations).where(thisOne);
    expect(row!.expiresAt.getTime() - row!.createdAt.getTime()).toBe(10 * 60_000);
    await db
      .update(confirmations)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(thisOne);
    expect(await code(placeOrder(ctx, userId, { confirmationId }))).toBe("CONFIRMATION_EXPIRED");
  });

  test("any cart change makes it stale, even one that is undone", async () => {
    const { userId, confirmationId } = await readyToPlace();
    await add(userId);
    await changeCart(ctx, userId, { dishId: "D0001", quantity: 1, mode: "set" });
    expect(await code(placeOrder(ctx, userId, { confirmationId }))).toBe("CONFIRMATION_STALE");
  });

  test("a changed address, budget or price makes it stale", async () => {
    const [moved, poorer, dearer] = await Promise.all([
      readyToPlace(),
      readyToPlace(),
      readyToPlace(),
    ]);
    await updateUser(moved.userId, { lat: 12.9, lng: 77.6 });
    await updateUser(poorer.userId, { budgetPaise: 100 });
    const newPrice = withCatalog((c) => (c.dishes.get("D0001")!.pricePaise += 100));
    expect(await code(placeOrder(ctx, moved.userId, moved))).toBe("CONFIRMATION_STALE");
    expect(await code(placeOrder(ctx, poorer.userId, poorer))).toBe("CONFIRMATION_STALE");
    expect(await code(placeOrder(newPrice, dearer.userId, dearer))).toBe("CONFIRMATION_STALE");
  });

  test("safety is checked again at preview and at place", async () => {
    const [jain, allergic, closing] = await Promise.all([
      readyToPlace(),
      readyToPlace(),
      readyToPlace(),
    ]);
    await updateUser(jain.userId, { diet: "jain" });
    expect(await code(previewOrder(ctx, jain.userId))).toBe("DIET_CONFLICT");
    expect(await code(placeOrder(ctx, jain.userId, jain))).toBe("DIET_CONFLICT");
    await updateUser(allergic.userId, { allergens: ["dosa"] }); // blocked by dish name
    expect(await code(previewOrder(ctx, allergic.userId))).toBe("ALLERGEN_CONFLICT");
    expect(await code(placeOrder(ctx, allergic.userId, allergic))).toBe("ALLERGEN_CONFLICT");
    const closed = withCatalog((c) => (c.restaurants.get("R001")!.isOpen = false));
    expect(await code(previewOrder(closed, closing.userId))).toBe("RESTAURANT_CLOSED");
    expect(await code(placeOrder(closed, closing.userId, closing))).toBe("RESTAURANT_CLOSED");
    // The user can still take the dish out.
    expect((await remove(jain.userId)).lines).toEqual([]);
  });

  test("an empty cart cannot be previewed", async () => {
    expect(await code(previewOrder(ctx, await newUser()))).toBe("CART_EMPTY");
  });
});

describe.concurrent("spending limits", () => {
  test("over budget is refused until approved, and the id stays usable", async () => {
    const { userId, confirmationId, preview } = await readyToPlace({ budgetPaise: 50_000 }, 2);
    expect(preview.approvalReasons).toEqual(["OVER_BUDGET"]);
    expect(await code(placeOrder(ctx, userId, { confirmationId }))).toBe(
      "OVER_BUDGET_NEEDS_APPROVAL",
    );
    expect(await orderCount(userId)).toBe(0);
    const order = await placeOrder(ctx, userId, { confirmationId, approveOverBudget: true });
    expect(order.totalPaise).toBe(68_600);
  });

  test("an approval sent before we asked does not count", async () => {
    const { userId, confirmationId } = await readyToPlace({ budgetPaise: 50_000 }, 7); // Rs 2,401
    const approve = (id: string) =>
      code(placeOrder(ctx, userId, { confirmationId: id, approveOverBudget: true }));
    expect(await approve(confirmationId)).toBe("OVER_BUDGET_NEEDS_APPROVAL");
    expect(await orderCount(userId)).toBe(0);

    // Being asked about one preview does not approve the next one.
    const next = await previewOrder(ctx, userId);
    expect(await approve(next.confirmationId)).toBe("OVER_BUDGET_NEEDS_APPROVAL");
    expect(await orderCount(userId)).toBe(0);
    expect(await approve(next.confirmationId)).toBe("OK");
  });

  test.each([
    { price: 200_000, reasons: [], result: "OK" },
    { price: 200_100, reasons: ["OVER_2000"], result: "OVER_BUDGET_NEEDS_APPROVAL" },
  ])("a total of $price paise gives $result", async ({ price, reasons, result }) => {
    const priced = withCatalog((c) => (c.dishes.get("D0001")!.pricePaise = price));
    const me = await newUser();
    await changeCart(priced, me, { dishId: "D0001", quantity: 1 });
    const preview = await previewOrder(priced, me);
    expect(preview.approvalReasons).toEqual(reasons);
    expect(await code(placeOrder(priced, me, preview))).toBe(result);
  });

  test("a total equal to the budget passes; max_total blocks the preview", async () => {
    const { userId, preview } = await readyToPlace({ budgetPaise: 34_300 });
    expect(preview.approvalReasons).toEqual([]);
    expect(await code(previewOrder(ctx, userId, { maxTotalPaise: 30_000 }))).toBe("OVER_MAX_TOTAL");
    expect(await code(previewOrder(ctx, userId, { maxTotalPaise: 34_300 }))).toBe("OK");
  });
});

describe.concurrent("tracking and cancelling", () => {
  test("status moves with time and cancelling stops at PREPARING", async () => {
    const { userId, confirmationId } = await readyToPlace();
    const { id } = await placeOrder(ctx, userId, { confirmationId });
    await ageOrder(id, 1);
    const accepted = await trackOrder(ctx, userId);
    expect(accepted).toMatchObject({ id, status: "ACCEPTED", canCancel: true });
    // The quote is the real cooking and travel time. Only the status is in a hurry.
    const quoted = accepted.estimatedDeliveryAt.getTime() - accepted.placedAt.getTime();
    expect(quoted).toBeGreaterThan(10 * 60_000);
    expect(accepted.timeline.at(-1)!.at.getTime() - accepted.placedAt.getTime()).toBeLessThan(quoted);
    await ageOrder(id, 2);
    const cooking = await trackOrder(ctx, userId, id);
    expect(cooking).toMatchObject({ status: "PREPARING", canCancel: false });
    expect(await code(cancelOrder(ctx, userId, id))).toBe("CANCEL_NOT_ALLOWED");
    await ageOrder(id, 500);
    expect((await trackOrder(ctx, userId, id)).status).toBe("DELIVERED");
  });

  test("a new order can be cancelled once", async () => {
    const { userId, confirmationId } = await readyToPlace();
    const { id } = await placeOrder(ctx, userId, { confirmationId });
    const cancel = () => code(cancelOrder(ctx, userId, id));
    expect((await Promise.all([cancel(), cancel()])).sort()).toEqual(["CANCEL_NOT_ALLOWED", "OK"]);
    expect((await trackOrder(ctx, userId, id)).status).toBe("CANCELLED");
  });

  test("other users cannot see or cancel an order", async () => {
    const [mine, stranger] = await Promise.all([readyToPlace(), newUser()]);
    const { id } = await placeOrder(ctx, mine.userId, mine);
    expect(await code(trackOrder(ctx, stranger, id))).toBe("NOT_FOUND");
    expect(await code(trackOrder(ctx, stranger))).toBe("NOT_FOUND");
    expect(await code(cancelOrder(ctx, stranger, id))).toBe("NOT_FOUND");
    expect(await code(cancelOrder(ctx, stranger, "not-an-id"))).toBe("NOT_FOUND");
    expect((await trackOrder(ctx, mine.userId, id)).status).toBe("PLACED");
  });
});
