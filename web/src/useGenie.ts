import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, errorText, genieTurn, type Cart, type Item, type PendingView } from "./api.js";

interface State { items: Item[]; pending: PendingView; busy: boolean }
const EMPTY: State = { items: [], pending: null, busy: false };

/** The chat with Genie. Lives above the tabs, so switching tabs keeps a running answer. */
export function useGenie(onCart: (cart: Cart) => void) {
  const [state, setState] = useState<State>(EMPTY);
  const [draft, setDraft] = useState(""); // the reply that is being written
  const [status, setStatus] = useState("");
  const running = useRef(false);

  const load = useCallback(async () => {
    const saved = await api<State>("GET", "/genie").catch(() => null);
    if (saved && !running.current) setState(saved);
  }, []);
  useEffect(() => void load(), [load]);

  // After a reload the server may still be finishing the last answer.
  const waiting = state.busy && !running.current;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => void load(), 1500);
    return () => clearInterval(timer);
  }, [waiting, load]);

  async function run(path: string, body: unknown = {}) {
    if (running.current) return;
    running.current = true;
    setState((s) => ({ ...s, busy: true }));
    const add = (item: Item) => setState((s) => ({ ...s, items: [...s.items, item] }));
    let finished = false;
    try {
      await genieTurn(path, body, (event) => {
        if (event.type === "text") setDraft((text) => text + event.text);
        if (event.type === "status") setStatus(event.text);
        if (event.type === "cart") onCart(event.cart);
        if (event.type === "item") {
          setDraft("");
          add(event.item);
        }
        if (event.type === "done") {
          finished = true;
          setState((s) => ({ ...s, pending: event.pending }));
        }
      });
    } catch (error) {
      const hint = error instanceof ApiError ? ` ${error.hint}` : "";
      add({ type: "notice", reason: "problem", text: errorText(error) + hint });
      finished = error instanceof ApiError && error.code !== "GENIE_BUSY";
    }
    running.current = false;
    setDraft("");
    setStatus("");
    setState((s) => ({ ...s, busy: false }));
    if (!finished) await load(); // the connection broke, so ask what really happened
  }

  return {
    ...state,
    draft,
    status,
    say: (text: string) => run("messages", { text }),
    preview: () => run("preview"),
    confirm: (confirmation_id: string, approve_amount: boolean) =>
      run("confirm", { confirmation_id, approve_amount }),
    /** The cart changed by hand, so the preview on screen no longer matches it. */
    cartChanged: () =>
      setState((s) => (s.pending?.type === "order" ? { ...s, pending: null } : s)),
    async reset() {
      await api("DELETE", "/genie");
      setState(EMPTY);
    },
  };
}

export type Genie = ReturnType<typeof useGenie>;
