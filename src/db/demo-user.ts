import { eq, sql } from "drizzle-orm";
import { hashPassword } from "../auth/password.js";
import type { Db } from "./client.js";
import { cartItems, carts, users } from "./schema.js";

// Public on purpose: this throwaway login is printed in the README.
export const DEMO_EMAIL = "demo@twiggy.example";
export const DEMO_PASSWORD = "twiggy-demo-2026";

const profile = {
  name: "Demo User",
  diet: "veg" as const,
  allergens: ["peanut"],
  budgetPaise: 50_000,
  city: "Bengaluru" as const,
  addressLine: "MG Road, Bengaluru",
  lat: 12.9756,
  lng: 77.6068,
};

/** Safe to run repeatedly: restores the demo profile and empties its cart. */
export async function seedDemoUser(db: Db): Promise<void> {
  const login = { passwordHash: await hashPassword(DEMO_PASSWORD), ...profile };
  await db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ email: DEMO_EMAIL, ...login })
      .onConflictDoUpdate({ target: users.email, set: login })
      .returning({ id: users.id });
    if (!user) throw new Error("Demo user was not saved");

    // Bumping the version also invalidates any preview of the old cart.
    const [cart] = await tx
      .update(carts)
      .set({ restaurantId: null, version: sql`${carts.version} + 1`, updatedAt: sql`now()` })
      .where(eq(carts.userId, user.id))
      .returning({ id: carts.id });
    if (cart) await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  });
}
