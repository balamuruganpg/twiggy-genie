import { eq } from "drizzle-orm";
import { z } from "zod";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { issueToken, revokeMcpTokens } from "../auth/tokens.js";
import { parseAllergens } from "../catalog/allergens.js";
import { CITY_CENTRES, distanceKm, parseCity } from "../catalog/geo.js";
import { CITIES, DEMO_EMAIL, DIETS } from "../constants.js";
import { users } from "../db/schema.js";
import { DomainError, storedText } from "../errors.js";
import type { Context } from "./context.js";

export const SESSION_DAYS = 30;
export const GUEST_DAYS = 7;
const MCP_TOKEN_DAYS = 90;
const MAX_KM_FROM_CENTRE = 60;

const diet = z.enum(DIETS);
const allergens = z.array(z.string().max(100)).max(30).transform(parseAllergens);
const city = z.string().transform((value, issue) => {
  const found = parseCity(value);
  if (found) return found;
  issue.addIssue({ code: "custom", message: `must be one of: ${CITIES.join(", ")}` });
  return z.NEVER;
});
const budget = z.number().min(0).max(1_000_000).nullable(); // rupees per order; null: no limit
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

// "vegan" is not here: it is stricter than veg, so treating it as veg would be unsafe.
const DIET_NAMES: Record<string, (typeof DIETS)[number]> = {
  vegetarian: "veg",
  pureveg: "veg",
  nonvegetarian: "nonveg",
  eggitarian: "eggetarian",
};

/** "Non-Veg" becomes "nonveg". Unknown names are left for the schema to refuse. */
function readDiet(value: unknown): unknown {
  if (typeof value !== "string") return value;
  const name = value.toLowerCase().replace(/[^a-z]/g, "");
  return DIET_NAMES[name] ?? name;
}

// Accepts the documented format and close variants, so a test script never fails here.
export const evalProfileInput = z.object({
  diet: z.preprocess(readDiet, diet),
  allergens: z.preprocess((v) => (typeof v === "string" ? [v] : (v ?? [])), allergens),
  city,
  budget: z.preprocess(
    (v) => (typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : v),
    budget.optional(),
  ),
});

const profileFields = {
  name: storedText().trim().min(1).max(80).nullable(),
  diet,
  allergens,
  city,
  budget,
  address_line: storedText().trim().min(1).max(200).nullable(),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
};

export const profilePatchInput = z.strictObject(profileFields).partial();

export const guestInput = z.strictObject({ diet, city, allergens: allergens.default([]), budget: budget.default(null) });

export const signUpInput = z.strictObject({
  ...profilePatchInput.shape,
  email,
  password: z.string().min(8, "must have at least 8 characters").max(128),
  diet,
  city,
});

export const logInInput = z.object({ email, password: z.string().max(128) });

const toPaise = (rupees: number | null) => (rupees === null ? null : Math.round(rupees * 100));

/** Turns validated input into columns, and rejects a location outside the city. */
function toColumns(input: z.output<typeof profilePatchInput>, currentCity?: string) {
  const { budget, address_line, lat, lng, ...same } = input;
  if ((lat == null) !== (lng == null)) {
    throw new DomainError("INVALID_INPUT", "lat and lng go together.", "Send both or neither.");
  }
  const cityName = CITIES.find((c) => c === (same.city ?? currentCity));
  if (lat != null && lng != null && cityName) {
    if (distanceKm({ lat, lng }, CITY_CENTRES[cityName]) > MAX_KM_FROM_CENTRE) {
      throw new DomainError(
        "INVALID_INPUT",
        `That location is too far from ${cityName}.`,
        "Choose the right city, or leave the location out to use the city centre.",
      );
    }
  }
  const moved = same.city !== undefined || address_line !== undefined;
  return {
    ...same,
    ...(budget !== undefined && { budgetPaise: toPaise(budget) }),
    ...(address_line !== undefined && { addressLine: address_line }),
    // A new address without a location must not keep the old one's coordinates.
    ...((moved || lat !== undefined) && { lat: lat ?? null, lng: lng ?? null }),
  };
}

export async function signUp({ db }: Context, input: z.output<typeof signUpInput>) {
  const { email, password, diet, city, ...rest } = input;
  const columns = toColumns({ ...rest, city });
  const passwordHash = await hashPassword(password);
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ ...columns, email, passwordHash, diet, city })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    if (!user) {
      throw new DomainError("EMAIL_TAKEN", "This email already has an account.", "Log in instead.");
    }
    return issueToken(tx, user.id, "session", SESSION_DAYS);
  });
}

// Checked when the email is unknown, so both failures take the same time.
let decoy: Promise<string> | undefined;

export async function logIn({ db }: Context, input: z.output<typeof logInInput>) {
  const [user] = await db
    .select({ id: users.id, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, input.email));
  const stored = user?.passwordHash ?? (await (decoy ??= hashPassword("no such user")));
  const correct = await verifyPassword(input.password, stored);
  if (!user || !correct) {
    // One message for both, so it does not reveal which emails have accounts.
    throw new DomainError("INVALID_LOGIN", "Wrong email or password.", "Check both and try again.");
  }
  return issueToken(db, user.id, "session", SESSION_DAYS);
}

/** A fresh user with this profile and a token, but no password. */
async function createUserWithoutLogin(
  { db }: Context,
  input: z.output<typeof evalProfileInput>,
  kind: "eval" | "session",
  days: number | null,
): Promise<string> {
  const { budget = null, ...profile } = input;
  return db.transaction(async (tx) => {
    const [user] = await tx
      .insert(users)
      .values({ ...profile, budgetPaise: toPaise(budget) })
      .returning({ id: users.id });
    return issueToken(tx, user!.id, kind, days);
  });
}

/** For automated tests. */
export const createEvalUser = (ctx: Context, input: z.output<typeof evalProfileInput>) =>
  createUserWithoutLogin(ctx, input, "eval", null);

/** For "Try it now": a private user in this browser, without an email. */
export const createGuest = (ctx: Context, input: z.output<typeof guestInput>) =>
  createUserWithoutLogin(ctx, input, "session", GUEST_DAYS);

/** Strangers share the demo login, so none of them may change its profile or take over its token. */
function refuseDemo({ email }: Account): void {
  if (email !== DEMO_EMAIL) return;
  throw new DomainError(
    "DEMO_ACCOUNT",
    "The demo login is shared, so its profile and token cannot be changed.",
    "Start as a guest to get your own.",
  );
}

/** A token for Claude, Cursor or another MCP client. A new one replaces the old one. */
export async function createMcpToken(ctx: Context, userId: string): Promise<string> {
  refuseDemo(await getAccount(ctx, userId));
  return ctx.db.transaction(async (tx) => {
    await revokeMcpTokens(tx, userId);
    return issueToken(tx, userId, "mcp", MCP_TOKEN_DAYS);
  });
}

export async function getAccount({ db }: Context, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new DomainError("NOT_FOUND", "User not found.", "Sign in again.");
  const { passwordHash: _, ...account } = user; // the hash never leaves this file
  return account;
}

export type Account = Awaited<ReturnType<typeof getAccount>>;

export async function updateAccount(
  ctx: Context,
  userId: string,
  input: z.output<typeof profilePatchInput>,
): Promise<Account> {
  const current = await getAccount(ctx, userId);
  refuseDemo(current);
  const columns = toColumns(input, current.city);
  if (Object.keys(columns).length > 0) {
    await ctx.db.update(users).set(columns).where(eq(users.id, userId));
  }
  return getAccount(ctx, userId);
}
