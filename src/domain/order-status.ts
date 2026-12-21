export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

export interface OrderTimes {
  placedAt: Date;
  cancelledAt: Date | null;
  prepMinutes: number;
  travelMinutes: number;
}

const ACCEPTED_AFTER = 1;
/** Cooking starts here, which is also when cancelling stops being possible. */
export const PREPARING_AFTER = 3;

const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + minutes * 60_000);

/**
 * The order-status simulator. Status is a pure function of an order's times and
 * the clock, so there is no background job to crash or to catch up.
 */
export function statusTimeline(order: OrderTimes): { status: OrderStatus; at: Date }[] {
  const ready = Math.max(order.prepMinutes, PREPARING_AFTER);
  return [
    { status: "PLACED", at: order.placedAt },
    { status: "ACCEPTED", at: addMinutes(order.placedAt, ACCEPTED_AFTER) },
    { status: "PREPARING", at: addMinutes(order.placedAt, PREPARING_AFTER) },
    { status: "OUT_FOR_DELIVERY", at: addMinutes(order.placedAt, ready) },
    { status: "DELIVERED", at: addMinutes(order.placedAt, ready + order.travelMinutes) },
  ];
}

export function orderStatus(order: OrderTimes, now: Date): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  // The latest step whose time has come.
  return statusTimeline(order).findLast((step) => step.at <= now)?.status ?? "PLACED";
}
