import { isKnownAllergen, words } from "../catalog/allergens.js";
import type { Dish } from "../catalog/load.js";
import type { Diet } from "../constants.js";

export interface SafetyProfile {
  diet: Diet;
  allergens: readonly string[]; // as returned by parseAllergens
}

export interface Conflict {
  code: "DIET_CONFLICT" | "ALLERGEN_CONFLICT";
  message: string;
}

const DIET_ALLOWS: Record<Diet, (dish: Dish) => boolean> = {
  jain: (d) => d.vegType === "veg" && d.jainFriendly,
  veg: (d) => d.vegType === "veg",
  eggetarian: (d) => d.vegType !== "nonveg",
  nonveg: () => true,
};

const DISH_KIND: Record<Dish["vegType"], string> = {
  veg: "is vegetarian but not Jain-friendly", // veg dishes only ever fail the jain rule
  egg: "contains egg",
  nonveg: "is non-vegetarian",
};

function contains(dish: Dish, allergen: string): boolean {
  if (dish.allergens.includes(allergen)) return true;
  if (isKnownAllergen(allergen)) return false;
  // The dataset does not record this one, so the dish name is all we have.
  const nameWords = words(dish.name);
  return words(allergen).some((w) => nameWords.includes(w));
}

/** Every reason this user must not have this dish. Empty means none was found. */
export function findConflicts(profile: SafetyProfile, dish: Dish): Conflict[] {
  const conflicts: Conflict[] = [];
  if (!DIET_ALLOWS[profile.diet](dish)) {
    conflicts.push({
      code: "DIET_CONFLICT",
      message: `${dish.name} ${DISH_KIND[dish.vegType]}; the profile diet is ${profile.diet}.`,
    });
  }
  for (const allergen of profile.allergens) {
    if (contains(dish, allergen)) {
      conflicts.push({
        code: "ALLERGEN_CONFLICT",
        message: `${dish.name} contains or may contain ${allergen.replace("_", " ")}.`,
      });
    }
  }
  return conflicts;
}

/** Allergens the dataset cannot confirm or rule out. The user must be told. */
export function unverifiedAllergens(profile: SafetyProfile): string[] {
  return profile.allergens.filter((a) => !isKnownAllergen(a));
}
