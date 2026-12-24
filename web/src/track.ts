// Where an order is, for the tracker. The status comes from the server; the clock only moves
// the rider between two steps, and never past the next one.
import type { Order } from "./api.js";

export const STAGES = [
  ["ACCEPTED", "Accepted"], ["PREPARING", "Cooking"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"],
] as const;
/** How far round the plate the rider is when each step of the timeline is reached. */
const REACHED = [0.02, 0.16, 0.42, 0.72, 1];

export const isActive = (order: Order) => order.status !== "DELIVERED" && order.status !== "CANCELLED";
/** -1: placed, but not accepted yet. */
export const stageOf = (order: Order) => STAGES.findIndex(([status]) => status === order.status);

export const statusLabel = (order: Order) =>
  order.status === "CANCELLED" ? "Cancelled" : STAGES[stageOf(order)]?.[1] ?? "Placed";

/** From 0 to 1. `now` is the server's time in ms. */
export function progress(order: Order, now: number): number {
  const at = order.timeline.findIndex((step) => step.status === order.status);
  const next = order.timeline[at + 1];
  if (at === -1) return 0;
  if (!next) return 1;
  const start = Date.parse(order.timeline[at]!.at);
  const share = (now - start) / (Date.parse(next.at) - start);
  return REACHED[at]! + (REACHED[at + 1]! - REACHED[at]!) * Math.min(0.94, Math.max(0, share));
}
