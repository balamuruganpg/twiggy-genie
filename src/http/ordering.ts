import type { FastifyInstance, FastifyRequest } from "fastify";
import { requestToken, requireUser } from "../auth/authenticate.js";
import { changeCart, viewCart } from "../domain/cart.js";
import type { Context } from "../domain/context.js";
import {
  cancelOrder,
  listOrders,
  placeOrder,
  previewOrder,
  trackOrder,
} from "../domain/orders.js";
import { getMenuFor, searchFor } from "../domain/shop.js";
import { parse } from "../errors.js";
import { cartItemInput, placeOrderInput, previewInput, searchInput, toFilters } from "../inputs.js";
import {
  presentCart,
  presentMenu,
  presentOrder,
  presentPreview,
  presentSearch,
} from "../present.js";

/** A URL holds only text, so "300" and "true" become a number and a boolean. */
function fromQuery(query: unknown): Record<string, unknown> {
  const convert = (key: string, value: unknown) => {
    if (key === "veg") return value === "true" ? true : value === "false" ? false : value;
    const isText = key === "query" || key === "city" || key === "cuisine";
    if (isText || typeof value !== "string" || value.trim() === "") return value;
    return Number(value);
  };
  return Object.fromEntries(
    Object.entries(query as Record<string, unknown>).map(([k, v]) => [k, convert(k, v)]),
  );
}

export function orderingRoutes(app: FastifyInstance, ctx: Context): void {
  const user = (request: FastifyRequest) => requireUser(ctx.db, requestToken(request));

  app.get("/api/restaurants", async (request) => {
    const userId = await user(request);
    const filters = toFilters(parse(searchInput, fromQuery(request.query)));
    return presentSearch(await searchFor(ctx, userId, filters));
  });

  app.get<{ Params: { id: string } }>("/api/restaurants/:id/menu", async (request) =>
    presentMenu(await getMenuFor(ctx, await user(request), request.params.id)),
  );

  app.get("/api/cart", async (request) => presentCart(await viewCart(ctx, await user(request))));

  app.post("/api/cart/items", async (request) => {
    const userId = await user(request);
    const { dish_id: dishId, quantity, mode } = parse(cartItemInput, request.body);
    return presentCart(await changeCart(ctx, userId, { dishId, quantity, mode }));
  });

  app.post("/api/orders/preview", async (request) => {
    const userId = await user(request);
    const { max_total } = parse(previewInput, request.body);
    const maxTotalPaise = max_total === undefined ? undefined : Math.round(max_total * 100);
    return presentPreview(await previewOrder(ctx, userId, { maxTotalPaise }));
  });

  app.post("/api/orders", async (request, reply) => {
    const userId = await user(request);
    const input = parse(placeOrderInput, request.body);
    const order = await placeOrder(ctx, userId, {
      confirmationId: input.confirmation_id,
      approveOverBudget: input.approve_over_budget,
    });
    return reply.code(201).send(presentOrder(order));
  });

  app.get("/api/orders", async (request) => ({
    orders: (await listOrders(ctx, await user(request))).map(presentOrder),
  }));

  app.get<{ Params: { id: string } }>("/api/orders/:id", async (request) =>
    presentOrder(await trackOrder(ctx, await user(request), request.params.id)),
  );

  app.post<{ Params: { id: string } }>("/api/orders/:id/cancel", async (request) =>
    presentOrder(await cancelOrder(ctx, await user(request), request.params.id)),
  );
}
