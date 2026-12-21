// Search and menus for a signed-in user: loads the profile, then asks search.ts.
import { DomainError } from "../errors.js";
import { loadProfile, type Context } from "./context.js";
import {
  getMenu,
  searchRestaurants,
  type RestaurantView,
  type SearchFilters,
  type SearchResult,
} from "./search.js";

export async function searchFor(
  { db, catalog }: Context,
  userId: string,
  filters: SearchFilters,
): Promise<SearchResult> {
  return searchRestaurants(catalog, await loadProfile(db, userId), filters);
}

export async function getMenuFor(
  { db, catalog }: Context,
  userId: string,
  restaurantId: string,
): Promise<RestaurantView> {
  const menu = getMenu(catalog, await loadProfile(db, userId), restaurantId);
  if (!menu) {
    throw new DomainError(
      "NOT_FOUND",
      `Restaurant ${restaurantId.slice(0, 20)} does not exist.`,
      "Use a restaurant id from search_restaurants, such as R001.",
    );
  }
  return menu;
}
