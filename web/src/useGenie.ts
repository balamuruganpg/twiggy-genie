import { useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, ApiError, errorText, genieTurn, savedChat, type Cart, type Item, type Order, type PendingView } from "./api.js";
import { createDraft } from "./draft.js";
import { inRupees } from "./rupees.js";

/** One line of the chat. `still`: it was on screen already, so it does not ease in. */
export interface Row { key: number; item: Item; still: boolean; turn: number } // one turn: a message and all that follows
interface State { rows: Row[]; pending: PendingView; busy: boolean; status: string; loaded: boolean }

let lastKey = 0;
let turn = 0;
const row = (item: Item, still = false): Row => ({ key: ++lastKey, item, still, turn });
/** A saved chat does not say where a turn began, but each message of the person starts one. */
const savedRow = (item: Item): Row => {
  if (item.type === "user") turn++;
  return row(item, true);
};

interface Options {
  isNew: boolean; // just logged in, so there is no saved chat to wait for
  onCart(cart: Cart): void;
  onOrder(order: Order): void;
  cartSaved(): Promise<unknown>; // Genie must see the cart that is on screen
  loadOrders(): Promise<void>;
}

/** The chat with Genie. Lives above the tabs, so switching tabs keeps a running answer. */
export function useGenie({ isNew, onCart, onOrder, cartSaved, loadOrders }: Options) {
  const [state, setState] = useState<State>({ rows: [], pending: null, busy: false, status: "", loaded: isNew });
  const [draft] = useState(createDraft); // the reply that is being written
  const running = useRef(false);
  const clearing = useRef<Promise<unknown> | null>(null);

  const actions = useMemo(() => {
    const change = (part: Partial<State>) => setState((s) => ({ ...s, ...part }));
    const add = (added: Row) => setState((s) => ({ ...s, rows: [...s.rows, added] }));

    async function load() {
      // Together with the orders, or a cancelled one would show as placed for a moment.
      const [saved] = await Promise.all([savedChat().catch(() => null), loadOrders()]);
      if (running.current) return;
      change(saved ? { ...saved, rows: saved.items.map(savedRow), loaded: true } : { loaded: true });
    }

    /** Shows the person's own words at once, then everything the server sends. */
    async function run(path: string, body: unknown, status: string, said?: string) {
      if (running.current) return;
      running.current = true;
      turn++;
      change({ busy: true, status });
      if (said !== undefined) add(row({ type: "user", text: inRupees(said) }));
      let echoed = said === undefined; // the server repeats our words; they are on screen already
      let finished = false;
      try {
        await Promise.all([cartSaved(), clearing.current]);
        await genieTurn(path, body, (event) => {
          if (event.type === "text") draft.add(event.text);
          if (event.type === "status") change({ status: event.text });
          if (event.type === "cart") onCart(event.cart);
          if (event.type === "item") {
            const { item } = event;
            if (item.type === "user" && !echoed) return void (echoed = true);
            if (item.type === "order") onOrder(item.order); // the thali gets its lid at once
            if (item.type === "tool" && item.name === "cancel_order") void loadOrders();
            // In one step, or the reply would vanish for a moment between draft and message.
            const wasWritten = item.type === "assistant" && draft.isShown();
            flushSync(() => {
              add(row(item, wasWritten));
              draft.clear();
            });
          }
          if (event.type === "done") {
            finished = true;
            change({ pending: event.pending });
          }
        });
      } catch (error) {
        const hint = error instanceof ApiError ? ` ${error.hint}` : "";
        add(row({ type: "notice", reason: "problem", text: errorText(error) + hint }));
        finished = error instanceof ApiError && error.code !== "GENIE_BUSY";
      }
      running.current = false;
      draft.clear();
      change({ busy: false, status: "" });
      if (!finished) await load(); // the connection broke, so ask what really happened
    }

    return {
      load,
      say: (text: string) => run("messages", { text }, "Thinking", text),
      preview: () => run("preview", {}, "Checking your cart"),
      confirm: (confirmation_id: string, approve_amount: boolean) =>
        run("confirm", { confirmation_id, approve_amount }, "Placing your order"),
      /** The cart changed by hand, so the preview on screen no longer matches it. */
      cartChanged: () => setState((s) => (s.pending?.type === "order" ? { ...s, pending: null } : s)),
      /** Everything has been seen, so nothing eases in again when the chat is opened next. */
      settle: () =>
        setState((s) => (s.rows.every((r) => r.still) ? s : { ...s, rows: s.rows.map((r) => (r.still ? r : { ...r, still: true })) })),
      /** Empties the chat at once. The next message waits until the server did the same. */
      reset() {
        change({ rows: [], pending: null });
        clearing.current = api("DELETE", "/genie").catch(load).finally(() => (clearing.current = null));
      },
    };
  }, [draft, onCart, onOrder, cartSaved, loadOrders]);

  useEffect(() => {
    if (!isNew) void actions.load();
  }, [isNew, actions]);

  // After a reload the server may still be finishing the last answer.
  const waiting = state.busy && !running.current;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void actions.load(), 1500);
    return () => clearInterval(timer);
  }, [waiting, actions]);

  return { ...state, draft, actions };
}

export type Genie = ReturnType<typeof useGenie>;
