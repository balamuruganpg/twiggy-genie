import { and, eq, sql } from "drizzle-orm";
import { destinationOf, travelMinutes } from "../catalog/geo.js";
import type { Catalog, Dish, Restaurant } from "../catalog/load.js";
import { cartItems, carts } from "../db/schema.js";
import { DomainError } from "../errors.js";
import { loadProfile, type Context, type Profile, type Tx } from "./context.js";
import { findConflicts, unverifiedAllergens } from "./guardrails.js";

export const MAX_QUANTITY = 50;

export interface CartLine {
  dish: Dish;
  quantity: number;
  lineTotalPaise: number;
}

export interface CartView {
  restaurant: Restaurant | null; // null when the cart is empty
  lines: CartLine[];
  totalPaise: number;
  prepMinutes: number; // the slowest dish; the kitchen cooks in parallel
  travelMinutes: number;
  etaApproximate: boolean;
  warnings: string[];
}

export interface CartChange {
  dishId: string;
  quantity: number;
  mode?: "add" | "set"; // "set" with 0 removes the dish
}

/**
 * Creates the cart if needed and locks its row until the transaction ends.
 * Every cart and order operation starts here, so one user's requests run in turn.
 */
export async function lockCart(tx: Tx, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

export type Cart = Awaited<ReturnType<typeof lockCart>>;

/** Records a change. The new version makes every older preview stale. */
async function saveCart(tx: Tx, cart: Cart, restaurantId: string | null): Promise<void> {
  await tx
    .update(carts)
    .set({ restaurantId, version: sql`${carts.version} + 1`, updatedAt: sql`now()` })
    .where(eq(carts.id, cart.id));
}

export async function clearCart(tx: Tx, cart: Cart): Promise<void> {
  await tx.delete(cartItems).where(eq(cartItems.cartId, cart.id));
  await saveCart(tx, cart, null);
}

export async function describeCart(
  tx: Tx,
  catalog: Catalog,
  cart: Cart,
  profile: Profile,
): Promise<CartView> {
  const rows = await tx
    .select()
    .from(cartItems)
    .where(eq(cartItems.cartId, cart.id))
    .orderBy(cartItems.dishId);
  const lines = rows.map((row): CartLine => {
    const dish = catalog.dishes.get(row.dishId);
    if (!dish) {
      throw new DomainError(
        "NOT_FOUND",
        `Dish ${row.dishId} is no longer on the menu.`,
        "Remove it with mode set and quantity 0.",
      );
    }
    return { dish, quantity: row.quantity, lineTotalPaise: dish.pricePaise * row.quantity };
  });

  const restaurant = lines[0] ? catalog.restaurants.get(lines[0].dish.restaurantId)! : null;
  const destination = destinationOf(profile);
  const warnings: string[] = [];
  if (restaurant) {
    const unverified = unverifiedAllergens(profile);
    if (unverified.length > 0) {
      warnings.push(`We cannot confirm whether these dishes contain: ${unverified.join(", ")}.`);
    }
    if (restaurant.city !== profile.city) {
      warnings.push(
        `${restaurant.name} is in ${restaurant.city}, but the delivery city is ${profile.city}.`,
      );
    }
  }
  return {
    restaurant,
    lines,
    totalPaise: lines.reduce((sum, line) => sum + line.lineTotalPaise, 0),
    prepMinutes: Math.max(0, ...lines.map((line) => line.dish.prepMinutes)),
    travelMinutes: restaurant ? travelMinutes(restaurant, destination) : 0,
    etaApproximate: destination.approximate,
    warnings,
  };
}

/** The safety gate used by add, preview and place. Throws if anything is wrong. */
export function assertOrderable(profile: Profile, restaurant: Restaurant, dishes: Dish[]): void {
  if (!restaurant.isOpen) {
    throw new DomainError(
      "RESTAURANT_CLOSED",
      `${restaurant.name} is closed and cannot take orders.`,
      "Choose an open restaurant.",
      { restaurant_id: restaurant.id },
    );
  }
  const conflicts = dishes.flatMap((dish) =>
    findConflicts(profile, dish).map((conflict) => ({ ...conflict, dish_id: dish.id })),
  );
  // An allergy is the more serious reason, so it names the error.
  const main = conflicts.find((c) => c.code === "ALLERGEN_CONFLICT") ?? conflicts[0];
  if (main) {
    throw new DomainError(
      main.code,
      conflicts.map((c) => c.message).join(" "),
      "Choose a dish marked safe for this user. This rule cannot be overridden.",
      { conflicts },
    );
  }
}

export async function changeCart(
  ctx: Context,
  userId: string,
  { dishId, quantity, mode = "add" }: CartChange,
): Promise<CartView> {
  const { db, catalog } = ctx;
  const smallest = mode === "set" ? 0 : 1;
  if (!Number.isInteger(quantity) || quantity < smallest || quantity > MAX_QUANTITY) {
    throw new DomainError(
      "INVALID_INPUT",
      `Quantity must be a whole number from ${smallest} to ${MAX_QUANTITY}.`,
      "Change the quantity and try again.",
    );
  }

  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const profile = await loadProfile(ctx, tx, userId);
    const thisItem = and(eq(cartItems.cartId, cart.id), eq(cartItems.dishId, dishId));

    if (quantity === 0) {
      // No safety checks: a user must always be able to take something out.
      const removed = await tx.delete(cartItems).where(thisItem).returning();
      if (removed.length > 0) {
        const left = await tx.$count(cartItems, eq(cartItems.cartId, cart.id));
        await saveCart(tx, cart, left > 0 ? cart.restaurantId : null);
      }
      return describeCart(tx, catalog, cart, profile);
    }

    const dish = catalog.dishes.get(dishId);
    if (!dish) {
      throw new DomainError(
        "NOT_FOUND",
        `Dish ${dishId} does not exist.`,
        "Use a dish id from search_restaurants or get_menu.",
      );
    }
    const restaurant = catalog.restaurants.get(dish.restaurantId)!;
    if (cart.restaurantId !== null && cart.restaurantId !== restaurant.id) {
      const current = catalog.restaurants.get(cart.restaurantId);
      throw new DomainError(
        "DIFFERENT_RESTAURANT",
        `The cart already has dishes from ${current?.name ?? cart.restaurantId}.`,
        "One order can use one restaurant. Remove the current dishes first, if the user agrees.",
        { cart_restaurant_id: cart.restaurantId, dish_restaurant_id: restaurant.id },
      );
    }
    assertOrderable(profile, restaurant, [dish]);

    const [existing] = await tx.select().from(cartItems).where(thisItem);
    const newQuantity = mode === "add" ? (existing?.quantity ?? 0) + quantity : quantity;
    if (newQuantity > MAX_QUANTITY) {
      throw new DomainError(
        "INVALID_INPUT",
        `The cart would have ${newQuantity} of ${dish.name}; the limit is ${MAX_QUANTITY}.`,
        "Use a smaller quantity.",
      );
    }
    await tx
      .insert(cartItems)
      .values({ cartId: cart.id, dishId, quantity: newQuantity })
      .onConflictDoUpdate({
        target: [cartItems.cartId, cartItems.dishId],
        set: { quantity: newQuantity },
      });
    await saveCart(tx, cart, restaurant.id);
    return describeCart(tx, catalog, cart, profile);
  });
}

export async function viewCart(ctx: Context, userId: string): Promise<CartView> {
  return ctx.db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    return describeCart(tx, ctx.catalog, cart, await loadProfile(ctx, tx, userId));
  });
}
