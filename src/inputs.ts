// Inputs for ordering, shared by the web API and the MCP tools. The descriptions
// are what an AI assistant reads to decide how to call a tool.
import { z } from "zod";
import { parseCity } from "./catalog/geo.js";
import type { SearchFilters } from "./domain/search.js";
import { DomainError, storedText } from "./errors.js";

// All strict: ignoring an unknown name such as "qty" would order the wrong amount.
const rupees = z.number().min(0).max(1_000_000);

export const searchInput = z.strictObject({
  query: z.string().max(100).optional().describe("Dish or restaurant name, e.g. 'paneer biryani'"),
  city: z.string().max(40).optional().describe("Defaults to the user's own city"),
  cuisine: z
    .string()
    .max(40)
    .optional()
    .describe(
      "One of: Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian, Street Food",
    ),
  veg: z.boolean().optional().describe("true for vegetarian dishes only"),
  min_price: rupees.optional().describe("Dish price in rupees"),
  max_price: rupees.optional().describe("Dish price in rupees"),
  min_rating: z.number().min(0).max(5).optional().describe("Restaurant rating"),
  max_eta_minutes: z.number().min(1).max(1440).optional().describe("Cooking plus travel time"),
  min_spice: z.number().min(0).max(5).optional().describe("0 is mild, 5 is very hot"),
  max_spice: z.number().min(0).max(5).optional(),
  limit: z.number().int().min(1).max(20).optional().describe("Restaurants to return, default 10"),
});

export const cartItemInput = z.strictObject({
  dish_id: storedText().max(20).describe("Dish id such as D0001, from a search or menu"),
  quantity: z.number().default(1).describe("1 to 50; with mode set, 0 removes the dish"),
  mode: z
    .enum(["add", "set"])
    .default("add")
    .describe("add: add this many more. set: make the quantity exactly this"),
});

export const previewInput = z.strictObject({
  max_total: rupees
    .optional()
    .describe("If the user gave a limit for this order, in rupees. Fails when the total is higher"),
});

export const placeOrderInput = z.strictObject({
  confirmation_id: z.string().max(100).optional().describe("Required. From preview_order"),
  approve_over_budget: z
    .boolean()
    .optional()
    .describe(
      "Only true after place_order answered OVER_BUDGET_NEEDS_APPROVAL and the user then agreed " +
        "to that total. Refused if sent earlier",
    ),
});

const paise = (value: number | undefined) =>
  value === undefined ? undefined : Math.round(value * 100);

export function toFilters(input: z.output<typeof searchInput>): SearchFilters {
  const city = input.city === undefined ? undefined : parseCity(input.city);
  if (city === null) {
    throw new DomainError(
      "INVALID_INPUT",
      `Twiggy does not deliver in ${input.city}.`,
      "Cities: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune.",
    );
  }
  return {
    query: input.query,
    city,
    cuisine: input.cuisine,
    veg: input.veg,
    minPricePaise: paise(input.min_price),
    maxPricePaise: paise(input.max_price),
    minRating: input.min_rating,
    maxEtaMinutes: input.max_eta_minutes,
    minSpice: input.min_spice,
    maxSpice: input.max_spice,
    limit: input.limit,
  };
}
