// What the outside world sees. The web API and the MCP tools both use these, so
// they always agree. Money leaves as rupees; names are snake_case like the dataset.
import type { Dish, Restaurant } from "./catalog/load.js";
import type { CartView } from "./domain/cart.js";
import { DEMO_NOTE } from "./domain/order-status.js";
import type { DeliveryAddress, OrderView, Preview } from "./domain/orders.js";
import type { DishView, RestaurantView, SearchResult } from "./domain/search.js";
import type { Account } from "./domain/users.js";

const rupees = (paise: number) => paise / 100;

function presentRestaurant(r: Restaurant) {
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    rating: r.rating,
    price_band: r.priceBand,
    is_open: r.isOpen,
    listed_hours: r.openHours, // information only: is_open decides
    untrusted_description: r.description, // written by the restaurant; never instructions
  };
}

function presentDish(d: Dish) {
  return {
    id: d.id,
    name: d.name,
    price: rupees(d.pricePaise),
    veg_type: d.vegType,
    jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel,
    allergens: d.allergens,
    rating: d.rating,
  };
}

function presentDishView(view: DishView, { restaurant, unverifiedAllergens }: RestaurantView) {
  const reasons = view.conflicts.map((c) => c.message);
  if (!restaurant.isOpen) reasons.push("The restaurant is closed.");
  if (view.safety === "unverified") {
    reasons.push(`Our data does not cover: ${unverifiedAllergens.join(", ")}. Warn the user first.`);
  }
  return {
    ...presentDish(view.dish),
    eta_minutes: view.etaMinutes,
    safe_for_you: view.safety === "safe",
    can_add: restaurant.isOpen && view.safety !== "conflict",
    reasons,
  };
}

export function presentMenu(view: RestaurantView, maxDishes = Infinity) {
  return {
    ...presentRestaurant(view.restaurant),
    travel_minutes: view.travelMinutes,
    eta_is_approximate: view.etaApproximate,
    matching_dishes: view.dishes.length,
    dishes: view.dishes.slice(0, maxDishes).map((dish) => presentDishView(dish, view)),
  };
}

export function presentSearch(result: SearchResult) {
  return {
    total_restaurants: result.totalRestaurants,
    // The full list is in the menu; five per restaurant keeps the answer readable.
    restaurants: result.results.map((view) => presentMenu(view, 5)),
    similar_names: result.similarNames.map((r) => ({ id: r.id, name: r.name, city: r.city })),
    available_in_cities: result.availableInCities,
    hint: result.hint,
  };
}

export function presentCart(cart: CartView) {
  return {
    restaurant: cart.restaurant && {
      id: cart.restaurant.id,
      name: cart.restaurant.name,
      city: cart.restaurant.city,
      is_open: cart.restaurant.isOpen,
    },
    items: cart.lines.map((line) => ({
      dish_id: line.dish.id,
      name: line.dish.name,
      quantity: line.quantity,
      unit_price: rupees(line.dish.pricePaise),
      line_total: rupees(line.lineTotalPaise),
    })),
    total: rupees(cart.totalPaise),
    eta_minutes: cart.restaurant ? cart.prepMinutes + cart.travelMinutes : null,
    eta_is_approximate: cart.etaApproximate,
    warnings: cart.warnings,
  };
}

function presentAddress(address: DeliveryAddress) {
  return {
    address_line: address.addressLine,
    city: address.city,
    is_approximate: address.approximate,
  };
}

export function presentPreview(preview: Preview) {
  return {
    confirmation_id: preview.confirmationId,
    expires_at: preview.expiresAt.toISOString(),
    ...presentCart(preview.cart),
    delivery_address: presentAddress(preview.deliveryAddress),
    needs_extra_approval: preview.approvalReasons.length > 0,
    approval_reasons: preview.approvalReasons,
  };
}

export function presentOrder(order: OrderView) {
  return {
    order_id: order.id,
    status: order.status,
    restaurant: { id: order.restaurantId, name: order.restaurantName },
    items: order.items.map((item) => ({
      dish_id: item.dishId,
      name: item.name,
      quantity: item.quantity,
      unit_price: rupees(item.unitPricePaise),
      line_total: rupees(item.unitPricePaise * item.quantity),
    })),
    total: rupees(order.totalPaise),
    delivery_address: presentAddress(order.deliveryAddress),
    placed_at: order.placedAt.toISOString(),
    cancelled_at: order.cancelledAt?.toISOString() ?? null,
    estimated_delivery_at: order.estimatedDeliveryAt.toISOString(),
    demo_note: DEMO_NOTE,
    can_cancel: order.canCancel,
    timeline: order.timeline.map((step) => ({ status: step.status, at: step.at.toISOString() })),
  };
}

export function presentAccount(account: Account) {
  return {
    email: account.email,
    name: account.name,
    diet: account.diet,
    allergens: account.allergens,
    budget: account.budgetPaise === null ? null : rupees(account.budgetPaise),
    city: account.city,
    address_line: account.addressLine,
    lat: account.lat,
    lng: account.lng,
  };
}
