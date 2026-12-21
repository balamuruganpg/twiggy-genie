import { expect, test } from "vitest";
import { orderStatus } from "../src/domain/order-status.js";

const placedAt = new Date("2026-12-22T12:00:00Z");
const order = { placedAt, cancelledAt: null, prepMinutes: 15, travelMinutes: 20 };
const after = (minutes: number) => new Date(placedAt.getTime() + minutes * 60_000);
const justBefore = (minutes: number) => new Date(after(minutes).getTime() - 1);

test.each([
  [1, "PLACED", "ACCEPTED"],
  [3, "ACCEPTED", "PREPARING"],
  [15, "PREPARING", "OUT_FOR_DELIVERY"],
  [35, "OUT_FOR_DELIVERY", "DELIVERED"],
])("at %i minutes the status moves from %s to %s", (minutes, before, next) => {
  expect(orderStatus(order, justBefore(minutes))).toBe(before);
  expect(orderStatus(order, after(minutes))).toBe(next);
});

test("starts as PLACED, stays DELIVERED, and CANCELLED wins", () => {
  expect(orderStatus(order, placedAt)).toBe("PLACED");
  expect(orderStatus(order, after(10_000))).toBe("DELIVERED");
  expect(orderStatus({ ...order, cancelledAt: after(2) }, after(100))).toBe("CANCELLED");
});
