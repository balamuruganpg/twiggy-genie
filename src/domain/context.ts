import { eq } from "drizzle-orm";
import type { Catalog } from "../catalog/load.js";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import type { Diet } from "../constants.js";
import { DomainError } from "../errors.js";

/** Limits a user mentioned only in chat. They can make the profile stricter, never looser. */
export interface ExtraLimits {
  diet?: Diet;
  allergens: string[]; // as returned by parseAllergens
}

export interface Context {
  db: Db;
  catalog: Catalog;
  extraLimits?: ExtraLimits;
}

const STRICTNESS: Diet[] = ["nonveg", "eggetarian", "veg", "jain"]; // each allows less

export const stricterDiet = (a: Diet, b: Diet): Diet =>
  STRICTNESS.indexOf(a) > STRICTNESS.indexOf(b) ? a : b;

/** A database transaction: everything inside it is saved, or nothing is. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The parts of a user the ordering rules need. Never includes the login. */
export async function loadProfile({ extraLimits }: Context, tx: Db | Tx, userId: string) {
  const [profile] = await tx
    .select({
      diet: users.diet,
      allergens: users.allergens,
      budgetPaise: users.budgetPaise,
      city: users.city,
      addressLine: users.addressLine,
      lat: users.lat,
      lng: users.lng,
    })
    .from(users)
    .where(eq(users.id, userId));
  if (!profile) throw new DomainError("NOT_FOUND", "User not found.", "Sign in again.");
  if (!extraLimits) return profile;
  const { diet = profile.diet, allergens } = extraLimits;
  return {
    ...profile,
    diet: stricterDiet(diet, profile.diet),
    allergens: [...new Set([...profile.allergens, ...allergens])],
  };
}

export type Profile = Awaited<ReturnType<typeof loadProfile>>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Postgres raises an error for a malformed id, so check before asking it. */
export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function rupees(paise: number): string {
  return `Rs ${(paise / 100).toLocaleString("en-IN")}`;
}
