import { sql, type SQL } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { aiSpend } from "../db/schema.js";

interface Reserved {
  /** Must follow every call. Without an amount, the cost is unknown and all of it stays counted. */
  settle(actualMicroUsd?: number): Promise<void>;
}

export interface Budget {
  /**
   * Sets money aside before a call.
   * "used_up": today's money is gone. "busy": other calls still hold the rest of it.
   */
  reserve(microUsd: number): Promise<Reserved | "used_up" | "busy">;
}

const TODAY = sql`(now() at time zone 'Asia/Kolkata')::date`;
const RETRY_MS = 400;

/**
 * The most a call can cost is counted first and corrected afterwards. One statement
 * checks and adds, so calls at the same moment cannot pass the cap together. If a
 * call fails, its full amount stays counted: too careful is better than too much.
 */
export function dailyBudget(db: Db, capUsd: number, today: SQL = TODAY, waitMs = 12_000): Budget {
  const cap = Math.round(capUsd * 1_000_000);
  // Set aside by calls that are still running here. Most of it comes back within seconds.
  let held = 0;

  async function tryReserve(amount: number): Promise<Reserved | null> {
    if (amount > cap) return null;
    const [row] = await db
      .insert(aiSpend)
      .values({ day: today, microUsd: amount })
      .onConflictDoUpdate({
        target: aiSpend.day,
        set: { microUsd: sql`${aiSpend.microUsd} + ${amount}` },
        setWhere: sql`${aiSpend.microUsd} + ${amount} <= ${cap}`,
      })
      .returning({ day: aiSpend.day });
    if (!row) return null;
    held += amount;
    return {
      async settle(actual = amount) {
        const change = Math.ceil(actual) - amount;
        try {
          await db
            .update(aiSpend)
            .set({ microUsd: sql`${aiSpend.microUsd} + ${change}` })
            .where(sql`${aiSpend.day} = ${row.day}`);
        } finally {
          held -= amount;
        }
      },
    };
  }

  return {
    async reserve(microUsd) {
      const amount = Math.ceil(microUsd);
      const deadline = Date.now() + waitMs;
      for (;;) {
        const reserved = await tryReserve(amount);
        if (reserved) return reserved;
        const [row] = await db.select().from(aiSpend).where(sql`${aiSpend.day} = ${today}`);
        // Would it fit if every running call turned out to be free? If not, waiting cannot help.
        if ((row?.microUsd ?? 0) - held + amount > cap) return "used_up";
        if (Date.now() >= deadline) return "busy";
        await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    },
  };
}
