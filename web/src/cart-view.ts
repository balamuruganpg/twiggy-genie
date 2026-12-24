// What the cart shows between a tap and the server's answer. Only for the eye: the
// server checks every change, and its answer always replaces this.
import type { Cart, Menu } from "./api.js";

export interface NewDish { id: string; name: string; price: number; restaurant: Pick<Menu, "id" | "name" | "city" | "is_open"> }
/** `dish` is set when the dish was not in the cart yet, so there is something to show. */
export interface Change { quantity: number; dish?: NewDish }

const exact = (rupees: number) => Math.round(rupees * 100) / 100;

export function withChanges(cart: Cart, changes: ReadonlyMap<string, Change>): Cart {
  if (changes.size === 0) return cart;
  let restaurant = cart.restaurant;
  const items = cart.items.map((item) => {
    const quantity = changes.get(item.dish_id)?.quantity ?? item.quantity;
    return { ...item, quantity, line_total: exact(item.unit_price * quantity) };
  });
  for (const { quantity, dish } of changes.values()) {
    if (!dish || cart.items.some((item) => item.dish_id === dish.id)) continue;
    if (restaurant && restaurant.id !== dish.restaurant.id) continue; // the server will refuse it
    restaurant ??= dish.restaurant;
    items.push({
      dish_id: dish.id, name: dish.name, quantity,
      unit_price: dish.price, line_total: exact(dish.price * quantity),
    });
  }
  // In the server's order, so no line jumps when its answer arrives.
  const kept = items.filter((item) => item.quantity > 0).sort((a, b) => (a.dish_id < b.dish_id ? -1 : 1));
  return {
    ...cart,
    restaurant: kept.length > 0 ? restaurant : null,
    items: kept,
    total: exact(kept.reduce((sum, item) => sum + item.line_total, 0)),
  };
}
