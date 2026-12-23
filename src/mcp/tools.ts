// The 8 tools. MCP clients and Genie both use this list. No safety rule lives
// here: each tool calls domain/, which decides.
import { z } from "zod";
import { changeCart, viewCart } from "../domain/cart.js";
import type { Context } from "../domain/context.js";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "../domain/orders.js";
import { getMenuFor, searchFor } from "../domain/shop.js";
import { describeUnexpected, DomainError, errorBody, parse, unexpectedError } from "../errors.js";
import { cartItemInput, placeOrderInput, previewInput, searchInput, toFilters } from "../inputs.js";
import {
  presentCart,
  presentMenu,
  presentOrder,
  presentPreview,
  presentSearch,
} from "../present.js";
import { cartOutput, menuOutput, orderOutput, previewOutput, searchOutput } from "./outputs.js";

interface ToolDefinition<I extends z.ZodObject, O extends z.ZodObject> {
  name: string;
  title: string;
  description: string;
  input: I;
  output: O;
  /** Hints for the client only, such as when to ask the user. They enforce nothing. */
  effect: "reads" | "changes" | "commits";
  run(ctx: Context, userId: string, input: z.output<I>): Promise<z.input<O>>;
}

export type Tool = ToolDefinition<z.ZodObject, z.ZodObject>;

/** Checks one tool's types against each other, then lets it join the common list. */
const define = <I extends z.ZodObject, O extends z.ZodObject>(tool: ToolDefinition<I, O>) =>
  tool as unknown as Tool;

export const tools: Tool[] = [
  define({
    name: "search_restaurants",
    title: "Search restaurants",
    description:
      "Find restaurants and dishes for this user. All filters are optional and combine with AND. " +
      "Each dish says if it is safe for the user's diet and allergies. " +
      "If nothing is found, this city has no such food: say so, and do not pass off something else. " +
      "Example: 'spicy veg biryani under 300' is query=biryani, veg=true, min_spice=3, max_price=300.",
    input: searchInput,
    output: searchOutput,
    effect: "reads",
    run: async (ctx, userId, input) =>
      presentSearch(await searchFor(ctx, userId, toFilters(input))),
  }),
  define({
    name: "get_menu",
    title: "Get menu",
    description:
      "The full menu of one restaurant, with each dish marked safe or not for this user and why. " +
      "Several dishes can share a name, so always use the dish id.",
    input: z.strictObject({ restaurant_id: z.string().max(20).describe("Such as R001") }),
    output: menuOutput,
    effect: "reads",
    run: async (ctx, userId, input) =>
      presentMenu(await getMenuFor(ctx, userId, input.restaurant_id)),
  }),
  define({
    name: "add_to_cart",
    title: "Add to cart",
    description:
      "Add a dish, or change how many. To make it two, use mode=set with quantity=2. To remove a " +
      "dish, use mode=set with quantity=0. To swap, remove one and add the other. " +
      "Refuses dishes that break the user's diet or allergies, closed restaurants, and a second " +
      "restaurant in the same cart. Do not try to work around a refusal.",
    input: cartItemInput,
    output: cartOutput,
    effect: "changes",
    run: async (ctx, userId, { dish_id: dishId, quantity, mode }) =>
      presentCart(await changeCart(ctx, userId, { dishId, quantity, mode })),
  }),
  define({
    name: "view_cart",
    title: "View cart",
    description: "The current cart with prices, total and delivery estimate.",
    // Not strict: some clients send a made-up argument when a tool takes none.
    input: z.object({}),
    output: cartOutput,
    effect: "reads",
    run: async (ctx, userId) => presentCart(await viewCart(ctx, userId)),
  }),
  define({
    name: "preview_order",
    title: "Preview order",
    description:
      "Check the cart and get a confirmation_id. Orders nothing. Show the user the items, total, " +
      "address, delivery estimate and warnings, then wait for a clear yes before place_order. " +
      "The id lasts 10 minutes, works once, and stops working if the cart changes.",
    input: previewInput,
    output: previewOutput,
    effect: "changes",
    run: async (ctx, userId, { max_total }) => {
      const maxTotalPaise = max_total === undefined ? undefined : Math.round(max_total * 100);
      return presentPreview(await previewOrder(ctx, userId, { maxTotalPaise }));
    },
  }),
  define({
    name: "place_order",
    title: "Place order",
    description:
      "Order the previewed cart. Call only after the user saw the preview and said yes. " +
      "If the total is over their budget or Rs 2,000 it answers OVER_BUDGET_NEEDS_APPROVAL and " +
      "orders nothing: ask the user about that amount first.",
    input: placeOrderInput,
    output: orderOutput,
    effect: "commits",
    run: async (ctx, userId, input) =>
      presentOrder(
        await placeOrder(ctx, userId, {
          confirmationId: input.confirmation_id,
          approveOverBudget: input.approve_over_budget,
        }),
      ),
  }),
  define({
    name: "track_order",
    title: "Track order",
    description:
      "Status and timeline of one order. Without order_id, the user's latest order. This is a demo: " +
      "the status moves faster than the quoted delivery time, and demo_note explains it.",
    input: z.strictObject({ order_id: z.string().max(100).optional().describe("From place_order") }),
    output: orderOutput,
    effect: "reads",
    run: async (ctx, userId, input) => presentOrder(await trackOrder(ctx, userId, input.order_id)),
  }),
  define({
    name: "cancel_order",
    title: "Cancel order",
    description:
      "Cancel an order. Possible only until the restaurant starts preparing it, 2 minutes " +
      "after placing. Call only when the user asks to cancel.",
    input: z.strictObject({ order_id: z.string().max(100).describe("From place_order") }),
    output: orderOutput,
    effect: "commits",
    run: async (ctx, userId, input) => presentOrder(await cancelOrder(ctx, userId, input.order_id)),
  }),
];

export type ToolResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; data: ReturnType<typeof errorBody> };

/** Runs a tool and never throws: a refusal is an answer the assistant must read. */
export async function runTool(
  ctx: Context,
  userId: string,
  tool: Tool,
  input: unknown,
  logProblem: (problem: string) => void,
): Promise<ToolResult> {
  try {
    // AI assistants often send null for "not given".
    const given = Object.entries((input ?? {}) as object).filter(([, value]) => value !== null);
    const args = parse(tool.input, Object.fromEntries(given));
    return { ok: true, data: await tool.run(ctx, userId, args) };
  } catch (error) {
    if (error instanceof DomainError) return { ok: false, data: errorBody(error) };
    logProblem(describeUnexpected(error));
    return { ok: false, data: errorBody(unexpectedError()) };
  }
}
