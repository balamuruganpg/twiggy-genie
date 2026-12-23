// Runs one turn of a chat. The AI chooses searches and cart changes. Code decides
// what counts as a yes, and only code can place an order.
import { parseAllergens } from "../catalog/allergens.js";
import { viewCart } from "../domain/cart.js";
import { trackOrder } from "../domain/orders.js";
import { loadProfile, rupees, stricterDiet, type Context } from "../domain/context.js";
import { describeUnexpected, DomainError, errorBody, parse } from "../errors.js";
import { runTool, type Tool, type ToolResult } from "../mcp/tools.js";
import { presentCart, type presentOrder, type presentPreview } from "../present.js";
import type { Budget } from "./budget.js";
import type { Cart, Chat, Item } from "./chats.js";
import { ModelUnavailable, type ChatModel, type ToolCall } from "./model.js";
import { SYSTEM_PROMPT } from "./prompt.js";
import { askInput, callable, cancelTool, describeCall, limitsInput, modelTools, placeTool, previewForAi, previewTool } from "./tools.js";
import { readAnswer } from "./yes.js";

const MAX_AI_CALLS = 8;
const TURN_TIMEOUT_MS = 120_000;
const MAX_HISTORY_CHARS = 80_000; // also limits what one message can cost

/** What the browser receives while a turn runs. */
export type GenieEvent =
  | { type: "status"; text: string }
  | { type: "text"; text: string } // a piece of a reply; the whole reply follows as an item
  | { type: "item"; item: Item }
  | { type: "cart"; cart: Cart }
  | { type: "done"; pending: PendingView; stats: Stats };

export interface Stats {
  ai_calls: number;
  tool_calls: number;
  cost_usd: number;
  input_tokens: number;
  cached_tokens: number; // the part of the input that was read from the cache
  output_tokens: number;
  ms: number;
}

/** Which button is active: the page greys out every other one. */
export type PendingView =
  | { type: "order"; confirmation_id: string; approve_amount: boolean }
  | { type: "cancel"; order_id: string }
  | null;

export function pendingView({ pending }: Chat): PendingView {
  if (!pending) return null;
  if (pending.type === "cancel") return { type: "cancel", order_id: pending.orderId };
  const { confirmationId, askedAboutAmount } = pending;
  return { type: "order", confirmation_id: confirmationId, approve_amount: askedAboutAmount };
}

export type Action =
  | { type: "message"; text: string }
  | { type: "preview" }
  | { type: "confirm"; confirmationId: string; approveAmount: boolean };

interface Deps {
  ctx: Context;
  model: ChatModel | null;
  budget: Budget;
  log(entry: Record<string, unknown>): void;
}

interface Turn {
  mayUseAi(): Promise<boolean>; // false when this visitor used their share
  chat: Chat;
  userId: string;
  ctx: Context; // includes the limits said in this chat
  stats: Stats;
  emit(event: GenieEvent): void;
  add(item: Item): void;
}

const PAUSED =
  "Genie's AI has used its budget for today and is paused until midnight, India time. " +
  "You can still order: open Browse, add dishes to your cart, then choose Review order.";
const OUT_OF_ORDER =
  "Genie's AI is switched off for now. This is on our side, so trying again will not help. " +
  "You can still order: open Browse, add dishes to your cart, then choose Review order.";
const BUSY =
  "Many people are talking to Genie right now. Please send that again in a few seconds. " +
  "Your cart is saved, and Browse works as usual.";
const USED_SHARE =
  "You have used your share of Genie's AI for today, so there is some left for others. " +
  "You can still order: open Browse, add dishes to your cart, then choose Review order.";
const NO_AI =
  "Genie's AI is not switched on here. You can still order: open Browse, add dishes to your " +
  "cart, then choose Review order.";

export function createGenie({ ctx: baseCtx, model, budget, log }: Deps) {
  const inTotal = (total: number) => rupees(Math.round(total * 100));

  async function useTool(turn: Turn, tool: Tool, input: unknown): Promise<ToolResult> {
    turn.stats.tool_calls++;
    const result = await runTool(turn.ctx, turn.userId, tool, input, (problem) =>
      log({ tool: tool.name, problem }),
    );
    const label = describeCall(turn.ctx.catalog, tool, input, result);
    turn.add({ type: "tool", name: tool.name, label, ok: result.ok, input, result: result.data });
    if (tool.name === "add_to_cart" && result.ok) {
      turn.chat.pending = null; // the preview showed a different cart
      turn.emit({ type: "cart", cart: result.data as unknown as Cart });
    }
    return result;
  }

  async function preview(turn: Turn, input: unknown, note = ""): Promise<ToolResult> {
    const result = await useTool(turn, previewTool, input);
    if (!result.ok) return result;
    if (note) turn.add({ type: "assistant", text: note });
    const shown = result.data as unknown as ReturnType<typeof presentPreview>;
    turn.chat.pending = {
      type: "order",
      confirmationId: shown.confirmation_id,
      total: shown.total,
      askedAboutAmount: false,
      isLatest: true,
    };
    const question = shown.needs_extra_approval
      ? `Reply yes to order for ${inTotal(shown.total)}. This is above your limit, so I will ask once more.`
      : `Reply yes to place this order for ${inTotal(shown.total)}.`;
    turn.add({ type: "preview", preview: shown, question });
    return result;
  }

  /** The only place in Genie that orders. It runs only for a yes that code recognised. */
  async function place(turn: Turn): Promise<void> {
    const { chat } = turn;
    const { pending } = chat;
    if (pending?.type !== "order") return;
    const result = await useTool(turn, placeTool, {
      confirmation_id: pending.confirmationId,
      approve_over_budget: pending.askedAboutAmount,
    });
    if (result.ok) {
      const order = result.data as unknown as ReturnType<typeof presentOrder>;
      chat.pending = null;
      chat.notes.push(`The user said yes and the server placed order ${order.order_id}.`);
      turn.add({ type: "order", order });
      turn.emit({ type: "cart", cart: presentCart(await viewCart(turn.ctx, turn.userId)) });
      return;
    }

    const { code, message } = result.data.error;
    if (code === "OVER_BUDGET_NEEDS_APPROVAL") {
      pending.askedAboutAmount = true;
      pending.isLatest = true;
      turn.add({
        type: "approval",
        confirmation_id: pending.confirmationId,
        question: `${message} Nothing is ordered yet. Do you still want it? Reply yes to order.`,
      });
    } else if (code === "INTERNAL") {
      // The order may or may not exist. The id works once, so trying again is safe.
      pending.isLatest = true;
      turn.add({
        type: "notice",
        reason: "problem",
        text: "Something went wrong while ordering. You can say yes again: it cannot order twice.",
      });
    } else if (code === "CONFIRMATION_STALE" || code === "CONFIRMATION_EXPIRED") {
      chat.pending = null;
      turn.add({
        type: "notice",
        reason: "info",
        text: `${message} Nothing was ordered. Here is a new preview.`,
      });
      const again = await preview(turn, {});
      if (!again.ok) turn.add({ type: "notice", reason: "problem", text: again.data.error.message });
    } else {
      chat.pending = null;
      turn.add({ type: "notice", reason: "problem", text: `${message} Nothing new was ordered.` });
    }
  }

  /** The AI asked to cancel. Checks that it is possible, then asks the person. */
  async function askToCancel(turn: Turn, call: ToolCall) {
    const { order_id } = parse(cancelTool.input, call.input) as { order_id: string };
    const order = await trackOrder(turn.ctx, turn.userId, order_id);
    if (!order.canCancel) {
      const message = `This order is ${order.status} and can no longer be cancelled.`;
      return { data: { error: { message } }, ok: false, ends: false };
    }
    turn.chat.pending = { type: "cancel", orderId: order.id, isLatest: true };
    const question = `Cancel the order from ${order.restaurantName} for ${rupees(order.totalPaise)}? Reply yes to cancel it.`;
    turn.add({ type: "cancel", order_id: order.id, question });
    return { data: { asked: true }, ok: true, ends: true };
  }

  async function cancel(turn: Turn, orderId: string): Promise<void> {
    turn.chat.pending = null;
    const result = await useTool(turn, cancelTool, { order_id: orderId });
    turn.chat.notes.push(result.ok ? `The server cancelled order ${orderId}.` : `Order ${orderId} was not cancelled.`);
    turn.add(
      result.ok
        ? { type: "assistant", text: "Your order is cancelled." }
        : { type: "notice", reason: "problem", text: result.data.error.message },
    );
  }

  /** Runs one call from the AI and says what to tell it. */
  async function runCall(turn: Turn, call: ToolCall, mayAsk: boolean, alreadySpoke: boolean) {
    const { chat } = turn;
    if (call.name === "ask_user") {
      if (!mayAsk) {
        const hint = "Choose something sensible, act on it and say what you assumed.";
        return { data: { error: { message: "You just asked a question.", hint } }, ok: false, ends: false };
      }
      const { question, options } = parse(askInput, call.input);
      chat.askedLastTurn = true;
      turn.add({ type: "question", question, options });
      return { data: { asked: true }, ok: true, ends: true };
    }
    if (call.name === "remember_limits") {
      const { diet, allergens } = parse(limitsInput, call.input);
      const added = parseAllergens(allergens);
      chat.limits.allergens = [...new Set([...chat.limits.allergens, ...added])];
      if (diet) chat.limits.diet = stricterDiet(chat.limits.diet ?? diet, diet);
      chat.pending = null; // it was made without this limit
      const { diet: dietNow, allergens: allergensNow } = await loadProfile(turn.ctx, turn.ctx.db, turn.userId);
      const data = { diet: dietNow, allergens: allergensNow };
      const label = `Noted for this chat: ${[...added.map((a) => `no ${a.replace("_", " ")}`), diet].filter(Boolean).join(", ")}`;
      turn.stats.tool_calls++;
      turn.add({ type: "tool", name: call.name, label, ok: true, input: call.input, result: data });
      return { data, ok: true, ends: false };
    }

    if (call.name === cancelTool.name) return askToCancel(turn, call);

    const tool = callable.get(call.name); // place_order is not in this list
    if (!tool) return { data: { error: { message: "No such tool." } }, ok: false, ends: false };
    if (tool === previewTool) {
      const { note, ...input } = parse(previewForAi, call.input) as { note?: string };
      const result = await preview(turn, input, alreadySpoke ? "" : note?.trim());
      return { ...result, ends: result.ok };
    }
    const input = tool.name === "search_restaurants" ? { limit: 5, ...(call.input as object) } : call.input;
    return { ...(await useTool(turn, tool, input)), ends: false };
  }

  /** Facts the AI needs each time, because buttons and other apps can change them too. */
  async function describeState({ chat, ctx, userId }: Turn): Promise<string> {
    const [profile, cart] = await Promise.all([loadProfile(ctx, ctx.db, userId), viewCart(ctx, userId)]);
    const time = new Date().toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata", weekday: "long", hour: "numeric", minute: "2-digit",
    });
    const items = cart.lines.map(
      ({ dish, quantity }) => `${quantity} x ${dish.name} [${dish.id}] at ${rupees(dish.pricePaise)}`,
    );
    const nearby = [...ctx.catalog.restaurants.values()].filter((r) => r.city === profile.city && r.isOpen);
    const cuisines = [...new Set(nearby.map((r) => r.cuisine))].sort();
    const notes = chat.notes.splice(0);
    return [
      "<state>",
      `Time in India: ${time}`,
      `User: diet ${profile.diet}; allergies: ${profile.allergens.join(", ") || "none"}; ` +
        `usual budget per order (a guide, not a limit): ${profile.budgetPaise === null ? "none" : rupees(profile.budgetPaise)}; ` +
        `delivery city: ${profile.city}`,
      `Cuisines open in ${profile.city}: ${cuisines.join(", ")}`,
      cart.restaurant
        ? `Cart: ${items.join("; ")}. From ${cart.restaurant.name} [${cart.restaurant.id}]. Total ${rupees(cart.totalPaise)}`
        : "Cart: empty",
      ...(chat.pending ? ["A preview is still open. Its button works until the cart changes."] : []),
      ...notes,
      "</state>",
    ].join("\n");
  }

  async function think(turn: Turn, text: string): Promise<void> {
    const { chat, stats } = turn;
    if (!model) return turn.add({ type: "notice", reason: "paused", text: NO_AI });
    if (!(await turn.mayUseAi())) return turn.add({ type: "notice", reason: "paused", text: USED_SHARE });
    const mayAsk = !chat.askedLastTurn;
    chat.askedLastTurn = false;
    if (JSON.stringify(chat.history).length > MAX_HISTORY_CHARS) {
      chat.history = []; // a new start: cutting pieces out would break the AI's own notes
      chat.notes.push("This chat was long, so its earlier part is no longer available to you.");
    }
    chat.history.push({ role: "user", text: `${await describeState(turn)}\n${text}` });
    const signal = AbortSignal.timeout(TURN_TIMEOUT_MS);

    while (stats.ai_calls < MAX_AI_CALLS) {
      const request = { system: SYSTEM_PROMPT, tools: modelTools, history: chat.history };
      turn.emit({ type: "status", text: "Thinking" }); // before reserving, which can wait a moment
      const reserved = await budget.reserve(model.maxCostMicroUsd(request));
      if (reserved === "used_up") return turn.add({ type: "notice", reason: "paused", text: PAUSED });
      if (reserved === "busy") return turn.add({ type: "notice", reason: "info", text: BUSY });
      stats.ai_calls++;
      const reply = await model
        .reply({ ...request, signal, onText: (piece) => turn.emit({ type: "text", text: piece }) })
        .catch(async (error: unknown) => {
          await reserved.settle(error instanceof ModelUnavailable ? 0 : undefined);
          throw error;
        });
      await reserved.settle(reply.costMicroUsd);
      stats.cost_usd += reply.costMicroUsd / 1_000_000;
      stats.input_tokens += reply.tokens.input;
      stats.cached_tokens += reply.tokens.cached;
      stats.output_tokens += reply.tokens.output;

      if (reply.stop === "refused") {
        chat.history = []; // otherwise the same words would be refused every time
        const sorry = "I cannot help with that. Tell me what you would like to eat.";
        return turn.add({ type: "assistant", text: sorry });
      }
      const said = reply.text.trim();
      if (said) turn.add({ type: "assistant", text: said });
      if (said || reply.calls.length > 0) {
        chat.history.push({ role: "assistant", text: reply.text, raw: reply.raw });
      }

      // Every call needs an answer in the history, also when we do not run it.
      const results = [];
      let ended = false;
      for (const call of reply.calls) {
        let outcome: { data: unknown; ok: boolean; ends: boolean };
        if (ended || reply.stop !== "tools") {
          outcome = { data: { error: { message: "Not run. Call it again if needed." } }, ok: false, ends: false };
        } else {
          outcome = await runCall(turn, call, mayAsk, said !== "").catch((error: unknown) => {
            if (error instanceof DomainError) return { data: errorBody(error), ok: false, ends: false };
            throw error;
          }).catch((error: unknown) => {
            log({ tool: call.name, problem: describeUnexpected(error) });
            return { data: { error: { message: "This tool failed." } }, ok: false, ends: false };
          });
        }
        ended ||= outcome.ends;
        results.push({ id: call.id, content: JSON.stringify(outcome.data), isError: !outcome.ok });
      }
      if (results.length > 0) chat.history.push({ role: "tools", results });

      if (ended) return;
      if (reply.stop === "done" || results.length === 0) {
        if (said && reply.stop === "done") return;
        return turn.add({ type: "notice", reason: "problem", text: "I lost my thread there. Please say that again." });
      }
    }
    turn.add({
      type: "notice",
      reason: "problem",
      text: "That took too many steps, so I stopped. Your cart is saved. Try a simpler request.",
    });
  }

  async function act(turn: Turn, action: Action): Promise<void> {
    const { chat } = turn;
    if (action.type === "message") {
      turn.add({ type: "user", text: action.text });
      // Only a plain yes straight after our own question orders anything.
      const answer = chat.pending?.isLatest ? readAnswer(action.text) : null;
      if (answer === "yes" && chat.pending?.type === "cancel") return cancel(turn, chat.pending.orderId);
      if (answer === "yes") return place(turn);
      if (answer === "no") {
        const kept = chat.pending?.type === "cancel";
        chat.pending = null;
        chat.notes.push(kept ? "The user kept the order." : "The user said no to the last preview. Nothing was ordered.");
        const text = kept ? "Okay, your order stays as it is." : "Okay, nothing was ordered. Your cart is still here.";
        return turn.add({ type: "assistant", text });
      }
      if (chat.pending?.type === "cancel") chat.pending = null; // cancelling is asked again if still wanted
      if (chat.pending) chat.pending.isLatest = false; // its button still works
      return think(turn, action.text);
    }

    if (action.type === "preview") {
      const result = await preview(turn, {});
      if (!result.ok) turn.add({ type: "notice", reason: "problem", text: result.data.error.message });
      return;
    }

    if (chat.pending?.type !== "order" || chat.pending.confirmationId !== action.confirmationId) {
      const text = "That preview is no longer active. Nothing was ordered by this click.";
      return turn.add({ type: "notice", reason: "info", text });
    }
    // A double click on the first button must not count as the second yes.
    if (chat.pending.askedAboutAmount && !action.approveAmount) {
      const text = "Please use the newer button, which asks about the amount.";
      return turn.add({ type: "notice", reason: "info", text });
    }
    return place(turn);
  }

  return {
    /** The caller must have claimed the chat, so only one turn runs at a time. */
    async run(
      chat: Chat,
      userId: string,
      action: Action,
      emit: (event: GenieEvent) => void,
      mayUseAi: () => Promise<boolean>,
    ) {
      const started = Date.now();
      const turn: Turn = {
        mayUseAi,
        chat,
        userId,
        ctx: { ...baseCtx, extraLimits: chat.limits },
        stats: {
          ai_calls: 0, tool_calls: 0, cost_usd: 0,
          input_tokens: 0, cached_tokens: 0, output_tokens: 0, ms: 0,
        },
        emit,
        add(item) {
          chat.items.push(item);
          emit({ type: "item", item });
        },
      };
      try {
        await act(turn, action);
      } catch (error) {
        log({ action: action.type, problem: describeUnexpected(error) });
        if (error instanceof ModelUnavailable && error.needsOwner) {
          turn.add({ type: "notice", reason: "paused", text: OUT_OF_ORDER });
        } else {
          const text = "Genie's AI did not answer. Your cart is saved. Try again, or use Browse to order.";
          turn.add({ type: "notice", reason: "problem", text });
        }
      } finally {
        chat.busy = false;
        chat.usedAt = Date.now();
        turn.stats.ms = Date.now() - started;
        if (turn.stats.ai_calls > 0) log({ genie: turn.stats });
        emit({ type: "done", pending: pendingView(chat), stats: turn.stats });
      }
    },
  };
}

export type Genie = ReturnType<typeof createGenie>;
