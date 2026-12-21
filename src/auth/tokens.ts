import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { authTokens } from "../db/schema.js";
import type { Tx } from "../domain/context.js";

/**
 * A plain SHA-256 is right here, unlike for passwords: the token is 256 random
 * bits, so nobody can guess it, and the check runs on every request.
 */
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Returns the token once. Only its hash is stored. `days` null: never expires. */
export async function issueToken(
  db: Db | Tx,
  userId: string,
  kind: "session" | "eval",
  days: number | null,
): Promise<string> {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.insert(authTokens).values({
    tokenHash: hash(token),
    userId,
    kind,
    expiresAt: days === null ? null : sql`now() + make_interval(days => ${days})`,
  });
  return token;
}

export async function findUserId(db: Db, token: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: authTokens.userId })
    .from(authTokens)
    .where(
      and(
        eq(authTokens.tokenHash, hash(token)),
        or(isNull(authTokens.expiresAt), gt(authTokens.expiresAt, sql`now()`)),
      ),
    );
  return row?.userId ?? null;
}

export async function revokeToken(db: Db, token: string): Promise<void> {
  await db.delete(authTokens).where(eq(authTokens.tokenHash, hash(token)));
}
