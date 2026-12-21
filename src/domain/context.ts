import { eq } from "drizzle-orm";
import type { Catalog } from "../catalog/load.js";
import type { Db } from "../db/client.js";
import { users } from "../db/schema.js";
import { DomainError } from "../errors.js";

export interface Context {
  db: Db;
  catalog: Catalog;
}

/** A database transaction: everything inside it is saved, or nothing is. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The parts of a user the ordering rules need. Never includes the login. */
export async function loadProfile(tx: Db | Tx, userId: string) {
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
  return profile;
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
