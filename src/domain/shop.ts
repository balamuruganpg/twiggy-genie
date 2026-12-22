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
  ctx: Context,
  userId: string,
  filters: SearchFilters,
): Promise<SearchResult> {
  return searchRestaurants(ctx.catalog, await loadProfile(ctx, ctx.db, userId), filters);
}

export async function getMenuFor(
  ctx: Context,
  userId: string,
  restaurantId: string,
): Promise<RestaurantView> {
  const menu = getMenu(ctx.catalog, await loadProfile(ctx, ctx.db, userId), restaurantId);
  if (!menu) {
    throw new DomainError(
      "NOT_FOUND",
      `Restaurant ${restaurantId.slice(0, 20)} does not exist.`,
      "Use a restaurant id from search_restaurants, such as R001.",
    );
  }
  return menu;
}
