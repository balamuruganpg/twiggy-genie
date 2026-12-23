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

const ACCEPTED_AFTER = 10 / 60; // 10 seconds
/** Cooking starts here, which is also when cancelling stops being possible. */
export const PREPARING_AFTER = 2;
/** Cooking and travel run this much faster than quoted, so a whole order can be watched. */
const DEMO_SPEED = 10;

/** Sent with every order, because the status arrives long before the quoted time. */
export const DEMO_NOTE =
  `Demo speed: ${PREPARING_AFTER} minutes after ordering, cooking and travel start to run ` +
  `${DEMO_SPEED} times faster than real life. The order is therefore delivered well before its quoted time.`;

const addMinutes = (date: Date, minutes: number) => new Date(date.getTime() + Math.round(minutes * 60_000));

/** The realistic time, as in the preview. The demo speed does not change it. */
export const quotedDelivery = (order: OrderTimes): Date =>
  addMinutes(order.placedAt, order.prepMinutes + order.travelMinutes);

/**
 * The order-status simulator. Status is a pure function of an order's times and
 * the clock, so there is no background job to crash or to catch up.
 */
export function statusTimeline(order: OrderTimes): { status: OrderStatus; at: Date }[] {
  const ready = PREPARING_AFTER + order.prepMinutes / DEMO_SPEED;
  return [
    { status: "PLACED", at: order.placedAt },
    { status: "ACCEPTED", at: addMinutes(order.placedAt, ACCEPTED_AFTER) },
    { status: "PREPARING", at: addMinutes(order.placedAt, PREPARING_AFTER) },
    { status: "OUT_FOR_DELIVERY", at: addMinutes(order.placedAt, ready) },
    { status: "DELIVERED", at: addMinutes(order.placedAt, ready + order.travelMinutes / DEMO_SPEED) },
  ];
}

export function orderStatus(order: OrderTimes, now: Date): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  // The latest step whose time has come.
  return statusTimeline(order).findLast((step) => step.at <= now)?.status ?? "PLACED";
}
