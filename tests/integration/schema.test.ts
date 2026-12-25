import { eq } from "drizzle-orm";
import { afterAll, expect, test } from "vitest";
import { findToken } from "../../src/auth/tokens.js";
import { loadCatalog } from "../../src/catalog/load.js";
import { createDb } from "../../src/db/client.js";
import { DEMO_EMAIL, DEMO_PASSWORD } from "../../src/constants.js";
import { seedDemoUser } from "../../src/db/demo-user.js";
import { cartItems, carts, confirmations, users } from "../../src/db/schema.js";
import { createMcpToken, logIn, updateAccount } from "../../src/domain/users.js";
import { testDatabase } from "./env.js";

const { db, close } = createDb(testDatabase().pooled);
afterAll(close);

/** Drizzle wraps the Postgres error; the broken constraint is on its cause. */
const constraint = (query: PromiseLike<unknown>) =>
  Promise.resolve(query).then(
    () => "accepted",
    (e: { cause?: { constraint?: string } }) => e.cause?.constraint,
  );

// Only this test may touch the demo user: test files run at the same time.
test("seeding twice keeps one demo user, restores it and empties its cart", async () => {
  await seedDemoUser(db);
  const [user] = await db.select().from(users).where(eq(users.email, DEMO_EMAIL));
  await db.insert(carts).values({ userId: user!.id }).onConflictDoNothing();
  const [cart] = await db.select().from(carts).where(eq(carts.userId, user!.id));
  await db.insert(cartItems).values({ cartId: cart!.id, dishId: "D0001", quantity: 2 });
  await db.update(users).set({ diet: "nonveg" }).where(eq(users.id, user!.id));

  await seedDemoUser(db);

  const after = await db.select().from(users).where(eq(users.email, DEMO_EMAIL));
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ id: user!.id, diet: "veg" });
  const login = { email: DEMO_EMAIL, password: DEMO_PASSWORD };
  const ctx = { db, catalog: loadCatalog() };
  const token = await logIn(ctx, login);
  expect((await findToken(db, token))?.userId).toBe(user!.id);
  expect(await db.select().from(cartItems).where(eq(cartItems.cartId, cart!.id))).toEqual([]);
  const [emptied] = await db.select().from(carts).where(eq(carts.id, cart!.id));
  expect(emptied!.version).toBe(cart!.version + 1);

  // Strangers share this login, so one of them must not remove the allergy or take over the token.
  const refused = { code: "DEMO_ACCOUNT" };
  await expect(updateAccount(ctx, user!.id, { allergens: [] })).rejects.toMatchObject(refused);
  await expect(createMcpToken(ctx, user!.id)).rejects.toMatchObject(refused);
  const [still] = await db.select().from(users).where(eq(users.id, user!.id));
  expect(still!.allergens).toEqual(["peanut"]);
});

test("the database refuses an unapproved order above Rs 2,000", async () => {
  const [user] = await db
    .insert(users)
    .values({ diet: "veg", city: "Pune" })
    .returning();
  const [cart] = await db.insert(carts).values({ userId: user!.id }).returning();
  const base = {
    userId: user!.id,
    cartId: cart!.id,
    cartVersion: 1,
    snapshot: {},
    expiresAt: new Date(),
  };
  const add = (over: Partial<typeof confirmations.$inferInsert> & { totalPaise: number }) =>
    constraint(db.insert(confirmations).values({ ...base, ...over }));
  const now = new Date();
  const over = { totalPaise: 200_001, approvalReasons: ["OVER_2000"] };

  expect(await add({ totalPaise: 200_000, consumedAt: now })).toBe("accepted");
  expect(await add({ totalPaise: 200_001 })).toBe("confirmations_over_2000_flagged");
  expect(await add({ ...over, consumedAt: now })).toBe("confirmations_approved_before_use");
  expect(await add({ ...over, approvedAt: now, consumedAt: now })).toBe("accepted");
});
