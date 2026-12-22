import { isDeepStrictEqual } from "node:util";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { destinationOf } from "../catalog/geo.js";
import { confirmations, orderItems, orders } from "../db/schema.js";
import { DomainError } from "../errors.js";
import {
  assertOrderable,
  clearCart,
  describeCart,
  lockCart,
  type Cart,
  type CartView,
} from "./cart.js";
import { isUuid, loadProfile, rupees, type Context, type Profile, type Tx } from "./context.js";
import { orderStatus, PREPARING_AFTER, statusTimeline } from "./order-status.js";

const CONFIRMATION_MINUTES = 10;
const REVIEW_LIMIT_PAISE = 200_000; // Rs 2,000

export type ApprovalReason = "OVER_BUDGET" | "OVER_2000";

export interface DeliveryAddress {
  addressLine: string | null;
  city: string;
  lat: number;
  lng: number;
  approximate: boolean;
}

export interface Preview {
  confirmationId: string;
  expiresAt: Date;
  cart: CartView;
  deliveryAddress: DeliveryAddress;
  approvalReasons: ApprovalReason[]; // empty: a plain yes is enough
}

/** The address always comes from the profile, never from chat or restaurant text. */
function addressOf(profile: Profile): DeliveryAddress {
  return { addressLine: profile.addressLine, city: profile.city, ...destinationOf(profile) };
}

function findApprovalReasons(profile: Profile, totalPaise: number): ApprovalReason[] {
  const reasons: ApprovalReason[] = [];
  if (profile.budgetPaise !== null && totalPaise > profile.budgetPaise) {
    reasons.push("OVER_BUDGET");
  }
  if (totalPaise > REVIEW_LIMIT_PAISE) reasons.push("OVER_2000");
  return reasons;
}

/** Re-reads the cart and re-runs every safety rule on it. */
async function checkedCart(tx: Tx, { catalog }: Context, cart: Cart, profile: Profile) {
  const view = await describeCart(tx, catalog, cart, profile);
  if (!view.restaurant) {
    throw new DomainError("CART_EMPTY", "The cart is empty.", "Add a dish first.");
  }
  const dishes = view.lines.map((line) => line.dish);
  assertOrderable(profile, view.restaurant, dishes);
  return { ...view, restaurant: view.restaurant };
}

export async function previewOrder(
  ctx: Context,
  userId: string,
  options: { maxTotalPaise?: number } = {},
): Promise<Preview> {
  return ctx.db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const profile = await loadProfile(ctx, tx, userId);
    const view = await checkedCart(tx, ctx, cart, profile);
    const max = options.maxTotalPaise;
    if (max !== undefined && view.totalPaise > max) {
      throw new DomainError(
        "OVER_MAX_TOTAL",
        `The total is ${rupees(view.totalPaise)}, above the requested ${rupees(max)}.`,
        "Choose cheaper dishes, or preview again without the limit if the user agrees.",
        { total: view.totalPaise / 100, max_total: max / 100 },
      );
    }

    const deliveryAddress = addressOf(profile);
    const approvalReasons = findApprovalReasons(profile, view.totalPaise);
    const [saved] = await tx
      .insert(confirmations)
      .values({
        userId,
        cartId: cart.id,
        cartVersion: cart.version,
        totalPaise: view.totalPaise,
        approvalReasons,
        snapshot: {
          restaurantId: view.restaurant.id,
          lines: view.lines.map((line) => ({
            dishId: line.dish.id,
            name: line.dish.name,
            quantity: line.quantity,
            unitPricePaise: line.dish.pricePaise,
          })),
          deliveryAddress,
        },
        expiresAt: sql`now() + make_interval(mins => ${CONFIRMATION_MINUTES})`,
      })
      .returning({ id: confirmations.id, expiresAt: confirmations.expiresAt });
    return {
      confirmationId: saved!.id,
      expiresAt: saved!.expiresAt,
      cart: view,
      deliveryAddress,
      approvalReasons,
    };
  });
}

const PREVIEW_AGAIN = "Call preview_order, show the user the result, and ask for a yes.";

export async function placeOrder(
  ctx: Context,
  userId: string,
  input: { confirmationId?: string; approveOverBudget?: boolean },
): Promise<OrderView> {
  const { confirmationId } = input;
  if (!confirmationId || !isUuid(confirmationId)) {
    throw new DomainError(
      "CONFIRMATION_REQUIRED",
      "A confirmation id from preview_order is required.",
      PREVIEW_AGAIN,
    );
  }

  const result = await ctx.db.transaction(async (tx) => {
    // The lock makes two simultaneous calls run one after the other.
    const cart = await lockCart(tx, userId);
    const [found] = await tx
      .select({
        confirmation: confirmations,
        expired: sql<boolean>`${confirmations.expiresAt} <= clock_timestamp()`,
      })
      .from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)))
      .for("update");
    if (!found) {
      // Same answer for "does not exist" and "belongs to someone else".
      throw new DomainError(
        "CONFIRMATION_REQUIRED",
        "This confirmation id is not valid for this user.",
        PREVIEW_AGAIN,
      );
    }
    const { confirmation, expired } = found;
    if (confirmation.consumedAt) {
      const [order] = await tx
        .select({ id: orders.id })
        .from(orders)
        .where(eq(orders.confirmationId, confirmation.id));
      throw new DomainError(
        "CONFIRMATION_USED",
        "This confirmation was already used to place an order.",
        "Do not order again. Use track_order to see the existing order.",
        { order_id: order?.id },
      );
    }
    if (expired) {
      throw new DomainError("CONFIRMATION_EXPIRED", "This confirmation has expired.", PREVIEW_AGAIN);
    }
    const stale = new DomainError(
      "CONFIRMATION_STALE",
      "The cart, price or profile changed after this preview.",
      PREVIEW_AGAIN,
    );
    if (confirmation.cartVersion !== cart.version) throw stale;

    // What the user agreed to must still be exactly what we are about to order.
    const profile = await loadProfile(ctx, tx, userId);
    const view = await checkedCart(tx, ctx, cart, profile);
    const deliveryAddress = addressOf(profile);
    const shown = confirmation.snapshot as { deliveryAddress: DeliveryAddress };
    const reasons = findApprovalReasons(profile, view.totalPaise);
    if (
      view.totalPaise !== confirmation.totalPaise ||
      !isDeepStrictEqual(shown.deliveryAddress, deliveryAddress) ||
      !isDeepStrictEqual(confirmation.approvalReasons, reasons)
    ) {
      throw stale;
    }

    // An approval counts only after we refused once and said the total. Otherwise an
    // assistant could approve its own order in the first call.
    const asked = confirmation.approvalRequestedAt !== null;
    if (reasons.length > 0 && !(asked && input.approveOverBudget === true)) {
      if (!asked) {
        await tx
          .update(confirmations)
          .set({ approvalRequestedAt: sql`now()` })
          .where(eq(confirmations.id, confirmation.id));
      }
      const limit = reasons.includes("OVER_2000")
        ? "Rs 2,000"
        : `the budget of ${rupees(profile.budgetPaise!)}`;
      // Returned, not thrown: throwing here would undo the update above.
      return new DomainError(
        "OVER_BUDGET_NEEDS_APPROVAL",
        `The total is ${rupees(view.totalPaise)}, above ${limit}.`,
        "Nothing was ordered. Tell the user the total and ask again. Only if they clearly agree, " +
          "call place_order with the same confirmation id and approve_over_budget true. " +
          "An approval sent before this answer does not count.",
        { reasons, total: view.totalPaise / 100 },
      );
    }

    await tx
      .update(confirmations)
      .set({ consumedAt: sql`now()`, approvedAt: reasons.length > 0 ? sql`now()` : null })
      .where(eq(confirmations.id, confirmation.id));
    const [order] = await tx
      .insert(orders)
      .values({
        userId,
        confirmationId: confirmation.id,
        restaurantId: view.restaurant.id,
        restaurantName: view.restaurant.name,
        totalPaise: view.totalPaise,
        deliveryAddress,
        prepMinutes: view.prepMinutes,
        travelMinutes: view.travelMinutes,
      })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(
      view.lines.map((line) => ({
        orderId: order!.id,
        dishId: line.dish.id,
        name: line.dish.name,
        unitPricePaise: line.dish.pricePaise,
        quantity: line.quantity,
      })),
    );
    await clearCart(tx, cart);
    return order!.id;
  });
  if (result instanceof DomainError) throw result;
  return trackOrder(ctx, userId, result);
}

/** Newest first. Always limited to one user's own orders. */
async function findOrders({ db }: Context, userId: string, limit: number, orderId?: string) {
  const found = await db
    // The database clock also decides cancelling, so the two always agree.
    .select({ order: orders, now: sql`clock_timestamp()`.mapWith(orders.placedAt) })
    .from(orders)
    .where(
      and(eq(orders.userId, userId), orderId === undefined ? undefined : eq(orders.id, orderId)),
    )
    .orderBy(desc(orders.placedAt))
    .limit(limit);
  if (found.length === 0) return [];

  const items = await db
    .select()
    .from(orderItems)
    .where(inArray(orderItems.orderId, found.map(({ order }) => order.id)))
    .orderBy(orderItems.dishId);
  return found.map(({ order, now }) => {
    const status = orderStatus(order, now);
    const timeline = statusTimeline(order);
    return {
      id: order.id,
      status,
      restaurantId: order.restaurantId,
      restaurantName: order.restaurantName,
      totalPaise: order.totalPaise,
      items: items
        .filter((item) => item.orderId === order.id)
        .map(({ orderId: _, ...item }) => item),
      deliveryAddress: order.deliveryAddress as DeliveryAddress,
      placedAt: order.placedAt,
      cancelledAt: order.cancelledAt,
      estimatedDeliveryAt: timeline.at(-1)!.at,
      timeline,
      canCancel: status === "PLACED" || status === "ACCEPTED",
    };
  });
}

export type OrderView = Awaited<ReturnType<typeof findOrders>>[number];

export function listOrders(ctx: Context, userId: string): Promise<OrderView[]> {
  return findOrders(ctx, userId, 20);
}

/** One order, or the latest one when no id is given. */
export async function trackOrder(
  ctx: Context,
  userId: string,
  orderId?: string,
): Promise<OrderView> {
  const valid = orderId === undefined || isUuid(orderId);
  const [order] = valid ? await findOrders(ctx, userId, 1, orderId) : [];
  if (!order) {
    throw new DomainError(
      "NOT_FOUND",
      orderId === undefined ? "This user has no orders yet." : "No such order for this user.",
      "Check the order id returned by place_order.",
    );
  }
  return order;
}

export async function cancelOrder(
  ctx: Context,
  userId: string,
  orderId: string,
): Promise<OrderView> {
  if (isUuid(orderId)) {
    // One statement checks owner, state and time, so nothing can change in between.
    const cancelled = await ctx.db
      .update(orders)
      .set({ cancelledAt: sql`clock_timestamp()` })
      .where(
        and(
          eq(orders.id, orderId),
          eq(orders.userId, userId),
          isNull(orders.cancelledAt),
          sql`${orders.placedAt} > clock_timestamp() - make_interval(mins => ${PREPARING_AFTER})`,
        ),
      )
      .returning({ id: orders.id });
    if (cancelled.length > 0) return trackOrder(ctx, userId, orderId);
  }
  const order = await trackOrder(ctx, userId, orderId); // throws if it is not theirs
  throw new DomainError(
    "CANCEL_NOT_ALLOWED",
    order.status === "CANCELLED"
      ? "This order is already cancelled."
      : `This order is ${order.status} and can no longer be cancelled.`,
    "Orders can be cancelled until the restaurant starts preparing them.",
    { status: order.status },
  );
}
