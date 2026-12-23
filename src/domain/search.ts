import { words } from "../catalog/allergens.js";
import { destinationOf, travelMinutes } from "../catalog/geo.js";
import { searchWords } from "../catalog/spelling.js";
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
  // Filled only when nothing matched, so the person or assistant knows the next step.
  similarNames: Restaurant[]; // always in the city that was searched
  availableInCities: City[];
  hint: string | null;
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

/**
 * "Spice House 7" does not exist, so offer "Spice Junction 13" from the same city. Sharing
 * only a food word is not enough: "Biryani Express 31" is no answer to "spicy biryani".
 */
function findSimilarNames(catalog: Catalog, queryWords: string[], food: string[], city: City): Restaurant[] {
  const wanted = queryWords.filter((w) => !/^\d+$/.test(w));
  return [...catalog.restaurants.values()]
    .filter((r) => r.city === city)
    .map((r) => {
      const shared = wanted.filter((w) => words(r.name).includes(w));
      return { r, shared: shared.length, onlyFood: shared.every((w) => food.includes(w)) };
    })
    .filter((x) => !x.onlyFood)
    .sort((a, b) => b.shared - a.shared)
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

// The filters an empty search can blame, in words for people.
const LIMITS: [keyof SearchFilters, string][] = [
  ["maxPricePaise", "the maximum price"],
  ["minPricePaise", "the minimum price"],
  ["maxEtaMinutes", "the delivery time"],
  ["minRating", "the minimum rating"],
  ["minSpice", "the minimum spice"],
  ["maxSpice", "the maximum spice"],
  ["cuisine", "the cuisine"],
];

type WhyEmpty = Pick<SearchResult, "similarNames" | "availableInCities" | "hint">;

/** Finds out what stopped a search, by searching again without parts of it. */
function explainEmpty(
  catalog: Catalog,
  shopper: Shopper,
  f: SearchFilters,
  city: City,
  queryWords: string[],
  aboutFood: boolean,
): WhyEmpty {
  const finds = (filters: SearchFilters, inCity = city, query = queryWords, isFood = aboutFood) =>
    findMatches(catalog, shopper, filters, inCity, query, isFood).length > 0;
  const because = (hint: string, more: Partial<WhyEmpty> = {}): WhyEmpty => ({
    similarNames: [], availableInCities: [], hint, ...more,
  });
  /** The food is missing in this city. Says where it is sold within the same limits. */
  const notHere = (hint: string, query: string[]) => {
    // Distance rules out other cities, so the delivery time is ignored here.
    const cities = CITIES.filter((c) => finds({ ...f, maxEtaMinutes: undefined }, c, query, true));
    return because(cities.length > 0 ? `${hint} Other cities that have it: ${cities.join(", ")}.` : hint, {
      availableInCities: cities,
    });
  };
  const open = [...catalog.restaurants.values()].filter((r) => r.city === city && r.isOpen);
  const cuisines = [...new Set(open.map((r) => r.cuisine))].sort().join(", ");

  if (f.cuisine !== undefined && !finds({ cuisine: f.cuisine }, city, [], true)) {
    const hint = `${city} has no "${f.cuisine}" restaurants. Cuisines there: ${cuisines}.`;
    return aboutFood ? notHere(hint, queryWords) : because(hint);
  }

  if (!finds({})) {
    if (aboutFood) return notHere(`${city} has no dish that matches "${f.query}".`, queryWords);
    const food = queryWords.filter((w) => isFoodQuery(catalog, [w]));
    const similarNames = findSimilarNames(catalog, queryWords, food, city);
    if (similarNames.length > 0) {
      const names = similarNames.map((r) => r.name).join(", ");
      return because(`Nothing in ${city} is called "${f.query}". The closest restaurant names there: ${names}.`, {
        similarNames,
      });
    }
    const dish = food.join(" ");
    if (food.length > 0 && finds({}, city, food, true)) {
      return because(
        `No dish in ${city} matches all of "${f.query}", but there are dishes that match "${dish}". ` +
          "Search for only that, and set taste, price and vegetarian as filters.",
      );
    }
    if (food.length > 0 && isFoodQuery(catalog, food)) {
      return notHere(`${city} has no dish that matches "${dish}".`, food);
    }
    return because(
      `Nothing in ${city} matches "${f.query}". Check the spelling, try a shorter dish name, ` +
        `or choose a cuisine there: ${cuisines}.`,
    );
  }

  const tooStrict = LIMITS.filter(([key]) => f[key] !== undefined && finds({ ...f, [key]: undefined }));
  if (tooStrict.length > 0) {
    const names = tooStrict.map(([, name]) => name).join(" or ");
    return because(`${city} has matches, but not within every limit. Changing ${names} would give some.`);
  }
  if (f.veg && finds({ ...f, veg: undefined })) {
    return because(`${city} has matches within these limits, but they are not vegetarian.`);
  }
  return because(`No dish in ${city} meets all these limits together. More than one has to change.`);
}

export function searchRestaurants(
  catalog: Catalog,
  shopper: Shopper,
  filters: SearchFilters = {},
): SearchResult {
  const city = filters.city ?? shopper.city;
  const queryWords = searchWords(filters.query ?? "");
  const aboutFood = isFoodQuery(catalog, queryWords);
  const matches = findMatches(catalog, shopper, filters, city, queryWords, aboutFood);
  const limit = Math.min(Math.max(filters.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);
  const why: WhyEmpty =
    matches.length === 0
      ? explainEmpty(catalog, shopper, filters, city, queryWords, aboutFood)
      : { similarNames: [], availableInCities: [], hint: null };
  return { results: matches.slice(0, limit), totalRestaurants: matches.length, ...why };
}

export function getMenu(
  catalog: Catalog,
  shopper: Shopper,
  restaurantId: string,
): RestaurantView | null {
  const restaurant = catalog.restaurants.get(restaurantId);
  return restaurant ? viewRestaurant(shopper, restaurant) : null;
}
