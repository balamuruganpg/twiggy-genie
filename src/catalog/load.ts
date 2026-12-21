import { readFileSync } from "node:fs";
import { z } from "zod";
import { CITIES } from "../constants.js";
import { allergensInName, parseAllergens, words } from "./allergens.js";
import { sanitise, tidy } from "./sanitise.js";

const restaurantRow = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(CITIES),
  cuisine: z.string().min(1),
  description: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating: z.number().min(0).max(5),
  open_hours: z.string().regex(/^\d{2}:\d{2}-\d{2}:\d{2}$/),
  is_open: z.boolean(),
  price_band: z.number().int().min(1).max(4),
});

const dishRow = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: z.string(),
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  spice_level: z.number().int().min(0).max(5), // the README says 1 to 5, the data has 0
  allergens: z.array(z.string()),
  price: z.number().int().positive(),
  prep_minutes: z.number().int().positive(),
  rating: z.number().min(0).max(5),
});

export interface Dish {
  id: string;
  restaurantId: string;
  name: string;
  nameWords: string[]; // from the original name; for allergen checks only, never shown
  vegType: "veg" | "egg" | "nonveg";
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  pricePaise: number;
  prepMinutes: number;
  rating: number;
}

export interface Restaurant {
  id: string;
  name: string;
  city: (typeof CITIES)[number];
  cuisine: string;
  description: string; // sanitised; the original text is not kept
  descriptionRedacted: boolean;
  lat: number;
  lng: number;
  rating: number;
  openHours: string;
  isOpen: boolean;
  priceBand: number;
  dishes: Dish[];
}

export interface Catalog {
  restaurants: ReadonlyMap<string, Restaurant>;
  dishes: ReadonlyMap<string, Dish>;
  cuisines: readonly string[];
}

function cleanName(raw: string, fallback: string): string {
  const { text, redacted } = sanitise(raw, 80);
  return redacted || !text ? fallback : text;
}

/** The original name read with and without gaps at tags, so neither hides a word. */
function nameForChecks(raw: string): string {
  return `${tidy(raw, " ")} . ${tidy(raw, "")}`;
}

/** Validates and cleans the raw rows. Throws on bad data, which stops the boot. */
export function buildCatalog(rawRestaurants: unknown, rawDishes: unknown): Catalog {
  const restaurants = new Map<string, Restaurant>();
  for (const r of z.array(restaurantRow).parse(rawRestaurants)) {
    if (restaurants.has(r.id)) throw new Error(`Duplicate restaurant ${r.id}`);
    const description = sanitise(r.description);
    restaurants.set(r.id, {
      id: r.id,
      name: cleanName(r.name, `Restaurant ${r.id}`),
      city: r.city,
      cuisine: cleanName(r.cuisine, "Other"),
      description: description.text,
      descriptionRedacted: description.redacted,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      openHours: r.open_hours,
      isOpen: r.is_open,
      priceBand: r.price_band,
      dishes: [],
    });
  }

  const dishes = new Map<string, Dish>();
  for (const d of z.array(dishRow).parse(rawDishes)) {
    if (dishes.has(d.id)) throw new Error(`Duplicate dish ${d.id}`);
    const restaurant = restaurants.get(d.restaurant_id);
    if (!restaurant) throw new Error(`Dish ${d.id} has unknown restaurant ${d.restaurant_id}`);
    const dish: Dish = {
      id: d.id,
      restaurantId: d.restaurant_id,
      name: cleanName(d.name, `Dish ${d.id}`),
      nameWords: words(nameForChecks(d.name)),
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      // The name is a second check in case the listed allergens miss one.
      allergens: [...new Set([...parseAllergens(d.allergens), ...allergensInName(nameForChecks(d.name))])],
      pricePaise: d.price * 100,
      prepMinutes: d.prep_minutes,
      rating: d.rating,
    };
    dishes.set(dish.id, dish);
    restaurant.dishes.push(dish);
  }

  const cuisines = [...new Set([...restaurants.values()].map((r) => r.cuisine))].sort();
  return { restaurants, dishes, cuisines };
}

/** Reads data/ from the project root; works from both src/ and dist/. */
export function loadCatalog(): Catalog {
  const read = (file: string): unknown =>
    JSON.parse(readFileSync(new URL(`../../data/${file}`, import.meta.url), "utf8"));
  return buildCatalog(read("restaurants.json"), read("dishes.json"));
}
