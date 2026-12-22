import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { CITIES, DIETS } from "../constants.js";

// Conventions: money is integer paise. Restaurant and dish ids are plain text
// without foreign keys, because the catalog lives in memory, not in Postgres.

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    email: text("email").unique(),
    passwordHash: text("password_hash"),
    name: text("name"),
    diet: text("diet", { enum: DIETS }).notNull(),
    allergens: text("allergens").array().notNull().default(sql`'{}'::text[]`),
    budgetPaise: integer("budget_paise"),
    city: text("city", { enum: CITIES }).notNull(),
    addressLine: text("address_line"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("users_diet_valid", sql`${t.diet} in ('veg', 'jain', 'eggetarian', 'nonveg')`),
    check(
      "users_city_valid",
      sql`${t.city} in ('Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune')`,
    ),
    check("users_email_lowercase", sql`${t.email} = lower(${t.email})`),
    check("users_budget_valid", sql`${t.budgetPaise} >= 0`),
    // Both set: signed-up user. Both null: eval user, who only has a token.
    check("users_login_complete", sql`(${t.email} is null) = (${t.passwordHash} is null)`),
    check("users_location_complete", sql`(${t.lat} is null) = (${t.lng} is null)`),
  ],
);

export const authTokens = pgTable(
  "auth_tokens",
  {
    // SHA-256 of the token. The token itself is shown once and never stored.
    tokenHash: text("token_hash").primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["session", "mcp", "eval"] }).notNull(),
    expiresAt: timestamptz("expires_at"), // null: does not expire
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("auth_tokens_kind_valid", sql`${t.kind} in ('session', 'mcp', 'eval')`),
    index("auth_tokens_user_id_idx").on(t.userId),
  ],
);

export const carts = pgTable("carts", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .notNull()
    .unique() // one reusable cart per user
    .references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id"), // null when the cart is empty
  version: integer("version").notNull().default(1), // +1 on every change
  updatedAt: timestamptz("updated_at").notNull().defaultNow(),
});

export const cartItems = pgTable(
  "cart_items",
  {
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.cartId, t.dishId] }),
    check("cart_items_quantity_range", sql`${t.quantity} between 1 and 50`),
  ],
);

export const confirmations = pgTable(
  "confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    cartId: uuid("cart_id")
      .notNull()
      .references(() => carts.id, { onDelete: "cascade" }),
    cartVersion: integer("cart_version").notNull(),
    totalPaise: integer("total_paise").notNull(),
    // Why this order needs a second, explicit yes. Empty: no approval needed.
    approvalReasons: text("approval_reasons").array().notNull().default(sql`'{}'::text[]`),
    // Set when place_order refuses and asks. An approval counts only after this.
    approvalRequestedAt: timestamptz("approval_requested_at"),
    approvedAt: timestamptz("approved_at"),
    snapshot: jsonb("snapshot").notNull(), // exactly what the user was shown
    expiresAt: timestamptz("expires_at").notNull(),
    consumedAt: timestamptz("consumed_at"), // set once, when the order is placed
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("confirmations_total_valid", sql`${t.totalPaise} >= 0`),
    check(
      "confirmations_reasons_valid",
      sql`${t.approvalReasons} <@ array['OVER_BUDGET', 'OVER_2000']::text[]`,
    ),
    check(
      "confirmations_over_2000_flagged",
      sql`${t.totalPaise} <= 200000 or 'OVER_2000' = any(${t.approvalReasons})`,
    ),
    check(
      "confirmations_approved_before_use",
      sql`${t.consumedAt} is null or cardinality(${t.approvalReasons}) = 0 or ${t.approvedAt} is not null`,
    ),
    index("confirmations_user_id_idx").on(t.userId),
    index("confirmations_cart_id_idx").on(t.cartId),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    confirmationId: uuid("confirmation_id")
      .notNull()
      .unique() // one confirmation can never create two orders
      .references(() => confirmations.id),
    restaurantId: text("restaurant_id").notNull(),
    restaurantName: text("restaurant_name").notNull(),
    totalPaise: integer("total_paise").notNull(),
    deliveryAddress: jsonb("delivery_address").notNull(), // copied from the profile
    // No status column: status is computed from these times when read.
    prepMinutes: integer("prep_minutes").notNull(),
    travelMinutes: integer("travel_minutes").notNull(),
    placedAt: timestamptz("placed_at").notNull().defaultNow(),
    cancelledAt: timestamptz("cancelled_at"),
  },
  (t) => [
    check("orders_total_valid", sql`${t.totalPaise} >= 0`),
    check("orders_minutes_valid", sql`${t.prepMinutes} >= 0 and ${t.travelMinutes} >= 0`),
    index("orders_user_placed_idx").on(t.userId, t.placedAt.desc()),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull(),
    name: text("name").notNull(), // copied, so history survives dataset changes
    unitPricePaise: integer("unit_price_paise").notNull(),
    quantity: integer("quantity").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.orderId, t.dishId] }),
    check("order_items_quantity_positive", sql`${t.quantity} > 0`),
    check("order_items_price_valid", sql`${t.unitPricePaise} >= 0`),
  ],
);

/** What Genie's AI cost per day in India. In the database, so a restart cannot reset the cap. */
export const aiSpend = pgTable("ai_spend", {
  day: date("day").primaryKey(),
  microUsd: bigint("micro_usd", { mode: "number" }).notNull(), // millionths of a dollar
});
