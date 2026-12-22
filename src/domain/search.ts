import { words } from "../catalog/allergens.js";
import { destinationOf, travelMinutes } from "../catalog/geo.js";
import type { Catalog, Dish, Restaurant } from "../catalog/load.js";
import { CITIES, type City } from "../constants.js";
import {
  findConflicts,
  unverifiedAllergens,
  type Conflict,
  type SafetyProfile,
} from "./guardrails.js";

export interface Shopper extends SafetyProfile {
  city: City;
  lat: number | null;
  lng: number | null;
}

export interface SearchFilters {
  query?: string;
  city?: City; // defaults to the shopper's city
  cuisine?: string;
  veg?: boolean; // true: vegetarian dishes only; false: no filter
  minPricePaise?: number;
  maxPricePaise?: number;
  minRating?: number; // restaurant rating
  maxEtaMinutes?: number;
  minSpice?: number;
  maxSpice?: number;
  limit?: number;
}

/**
 * "unverified": no conflict found, but the user has an allergen the dataset does
 * not record. It can be ordered after a warning, but is never called safe.
 */
export type Safety = "safe" | "unverified" | "conflict";
const SAFETY_ORDER: Record<Safety, number> = { safe: 0, unverified: 1, conflict: 2 };

export interface DishView {
  dish: Dish;
  etaMinutes: number;
  safety: Safety;
  conflicts: Conflict[];
}

export interface RestaurantView {
  restaurant: Restaurant;
  travelMinutes: number;
  etaApproximate: boolean;
  unverifiedAllergens: string[];
  dishes: DishView[]; // safest first, then by rating
}

export interface SearchResult {
  results: RestaurantView[];
  totalRestaurants: number; // before `limit`
  // Filled only when nothing matched, so the assistant can offer a next step.
  similarNames: Restaurant[];
  availableInCities: City[];
}

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 20;

function viewRestaurant(
  shopper: Shopper,
  restaurant: Restaurant,
  keep: (dish: Dish, etaMinutes: number) => boolean = () => true,
): RestaurantView {
  const destination = destinationOf(shopper);
  const travel = travelMinutes(restaurant, destination);
  const unverified = unverifiedAllergens(shopper);
  const dishes = restaurant.dishes
    .filter((dish) => keep(dish, dish.prepMinutes + travel))
    .map((dish): DishView => {
      const conflicts = findConflicts(shopper, dish);
      const safety =
        conflicts.length > 0 ? "conflict" : unverified.length > 0 ? "unverified" : "safe";
      return { dish, etaMinutes: dish.prepMinutes + travel, safety, conflicts };
    })
    .sort(
      (a, b) => SAFETY_ORDER[a.safety] - SAFETY_ORDER[b.safety] || b.dish.rating - a.dish.rating,
    );
  return {
    restaurant,
    travelMinutes: travel,
    etaApproximate: destination.approximate,
    unverifiedAllergens: unverified,
    dishes,
  };
}

function hasEveryWord(queryWords: string[], text: string): boolean {
  const target = words(text);
  return queryWords.every((q) =>
    // Short words and numbers must match exactly: "7" must not match "71".
    target.some((t) => t === q || (q.length >= 4 && t.startsWith(q))),
  );
}

const isThisFood = (queryWords: string[], restaurant: Restaurant, dish: Dish) =>
  hasEveryWord(queryWords, `${dish.name} ${restaurant.cuisine}`);

/**
 * The query is about food if any dish in any city matches it; otherwise it names a
 * restaurant. Never both: "Biryani Express 31" sells only desserts, so its name must not
 * answer a search for biryani.
 */
function isFoodQuery(catalog: Catalog, queryWords: string[]): boolean {
  return [...catalog.dishes.values()].some((dish) =>
    isThisFood(queryWords, catalog.restaurants.get(dish.restaurantId)!, dish),
  );
}

/** "Spice House 7" does not exist, so offer "Spice House 64" rather than guess. */
function findSimilarNames(catalog: Catalog, queryWords: string[], city: City): Restaurant[] {
  const wanted = queryWords.filter((w) => !/^\d+$/.test(w));
  return [...catalog.restaurants.values()]
    .map((r) => {
      const name = words(r.name);
      return { r, shared: wanted.filter((w) => name.includes(w)).length };
    })
    .filter((x) => x.shared > 0)
    .sort((a, b) => b.shared - a.shared || Number(b.r.city === city) - Number(a.r.city === city))
    .slice(0, 3)
    .map((x) => x.r);
}

function findMatches(
  catalog: Catalog,
  shopper: Shopper,
  f: SearchFilters,
  city: City,
  queryWords: string[],
  aboutFood: boolean,
): RestaurantView[] {
  const cuisine = f.cuisine?.trim().toLowerCase();

  return [...catalog.restaurants.values()]
    .filter(
      (r) =>
        r.city === city &&
        (cuisine === undefined || r.cuisine.toLowerCase() === cuisine) &&
        (f.minRating === undefined || r.rating >= f.minRating),
    )
    .map((r) =>
      viewRestaurant(
        shopper,
        r,
        (dish, eta) =>
          (!f.veg || dish.vegType === "veg") &&
          (f.minPricePaise === undefined || dish.pricePaise >= f.minPricePaise) &&
          (f.maxPricePaise === undefined || dish.pricePaise <= f.maxPricePaise) &&
          (f.maxEtaMinutes === undefined || eta <= f.maxEtaMinutes) &&
          (f.minSpice === undefined || dish.spiceLevel >= f.minSpice) &&
          (f.maxSpice === undefined || dish.spiceLevel <= f.maxSpice) &&
          (aboutFood ? isThisFood(queryWords, r, dish) : hasEveryWord(queryWords, r.name)),
      ),
    )
    .filter((view) => view.dishes.length > 0)
    // Open first, then restaurants with something safe to order, then rating.
    .sort(
      (a, b) =>
        Number(b.restaurant.isOpen) - Number(a.restaurant.isOpen) ||
        SAFETY_ORDER[a.dishes[0]!.safety] - SAFETY_ORDER[b.dishes[0]!.safety] ||
        b.restaurant.rating - a.restaurant.rating,
    );
}

export function searchRestaurants(
  catalog: Catalog,
  shopper: Shopper,
  filters: SearchFilters = {},
): SearchResult {
  const city = filters.city ?? shopper.city;
  const queryWords = words(filters.query ?? "");
  const aboutFood = isFoodQuery(catalog, queryWords);
  const matches = findMatches(catalog, shopper, filters, city, queryWords, aboutFood);
  const limit = Math.min(Math.max(filters.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const result: SearchResult = {
    results: matches.slice(0, limit),
    totalRestaurants: matches.length,
    similarNames: [],
    availableInCities: [],
  };
  if (matches.length === 0) {
    // Distance rules out other cities, so the ETA limit is ignored here.
    const anywhere = { ...filters, maxEtaMinutes: undefined };
    if (!aboutFood) result.similarNames = findSimilarNames(catalog, queryWords, city);
    result.availableInCities = CITIES.filter(
      (c) => c !== city && findMatches(catalog, shopper, anywhere, c, queryWords, aboutFood).length > 0,
    );
  }
  return result;
}

export function getMenu(
  catalog: Catalog,
  shopper: Shopper,
  restaurantId: string,
): RestaurantView | null {
  const restaurant = catalog.restaurants.get(restaurantId);
  return restaurant ? viewRestaurant(shopper, restaurant) : null;
}
