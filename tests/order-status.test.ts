import { expect, test } from "vitest";
import { orderStatus, quotedDelivery, statusTimeline } from "../src/domain/order-status.js";

const placedAt = new Date("2026-12-22T12:00:00Z");
const order = { placedAt, cancelledAt: null, prepMinutes: 15, travelMinutes: 20 };
const after = (minutes: number) => new Date(placedAt.getTime() + minutes * 60_000);
const justBefore = (minutes: number) => new Date(after(minutes).getTime() - 1);

// Cooking (15 minutes) and travel (20) run 10 times faster, after 2 minutes to cancel.
test.each([
  [10 / 60, "PLACED", "ACCEPTED"],
  [2, "ACCEPTED", "PREPARING"],
  [3.5, "PREPARING", "OUT_FOR_DELIVERY"],
  [5.5, "OUT_FOR_DELIVERY", "DELIVERED"],
])("at %f minutes the status moves from %s to %s", (minutes, before, next) => {
  expect(orderStatus(order, justBefore(minutes))).toBe(before);
  expect(orderStatus(order, after(minutes))).toBe(next);
});

test("the quoted delivery time stays realistic", () => {
  expect(quotedDelivery(order)).toEqual(after(35));
});

test("every status gets its turn, even for the fastest order", () => {
  const times = statusTimeline({ ...order, prepMinutes: 0, travelMinutes: 1 }).map((step) => step.at.getTime());
  expect(times).toEqual([...times].sort((a, b) => a - b));
  expect(orderStatus({ ...order, prepMinutes: 1 }, after(2))).toBe("PREPARING");
});

test("starts as PLACED, stays DELIVERED, and CANCELLED wins", () => {
  expect(orderStatus(order, placedAt)).toBe("PLACED");
  expect(orderStatus(order, after(10_000))).toBe("DELIVERED");
  expect(orderStatus({ ...order, cancelledAt: after(2) }, after(100))).toBe("CANCELLED");
});
