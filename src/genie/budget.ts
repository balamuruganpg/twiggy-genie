import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { aiSpend } from "../db/schema.js";

export interface Budget {
  /** Sets money aside before a call. Returns null when that would pass today's cap. */
  reserve(microUsd: number): Promise<{ settle(actualMicroUsd: number): Promise<void> } | null>;
}

const TODAY = sql`(now() at time zone 'Asia/Kolkata')::date`;

/**
 * The most a call can cost is counted first and corrected afterwards. One statement
 * checks and adds, so calls at the same moment cannot pass the cap together. If a
 * call fails, its full amount stays counted: too careful is better than too much.
 */
export function dailyBudget(db: Db, capUsd: number, today: SQL = TODAY): Budget {
  const cap = Math.round(capUsd * 1_000_000);
  return {
    async reserve(amount) {
      const reserved = Math.ceil(amount);
      if (reserved > cap) return null;
      const [row] = await db
        .insert(aiSpend)
        .values({ day: today, microUsd: reserved })
        .onConflictDoUpdate({
          target: aiSpend.day,
          set: { microUsd: sql`${aiSpend.microUsd} + ${reserved}` },
          setWhere: sql`${aiSpend.microUsd} + ${reserved} <= ${cap}`,
        })
        .returning({ day: aiSpend.day });
      if (!row) return null;
      return {
        async settle(actual) {
          const change = Math.ceil(actual) - reserved;
          await db
            .update(aiSpend)
            .set({ microUsd: sql`${aiSpend.microUsd} + ${change}` })
            .where(sql`${aiSpend.day} = ${row.day}`);
        },
      };
    },
  };
}
