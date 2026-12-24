import { useEffect, useMemo, useRef, useState } from "react";
import { api, errorText, type Cart } from "./api.js";
import { withChanges, type Change, type NewDish } from "./cart-view.js";

/**
 * The cart. A tap shows at once and is sent in the background, one request at a time.
 * Tapping + three times sends the first change and then only the last quantity.
 */
export function useCart() {
  const [saved, setSaved] = useState<Cart | null>(null); // the server's last answer
  const [changes, setChanges] = useState<ReadonlyMap<string, Change>>(new Map()); // not confirmed yet
  const [problem, setProblem] = useState<{ dishId: string | null; text: string } | null>(null);
  // The same two values, readable between two renders.
  const latest = useRef<Cart | null>(null);
  const waiting = useRef(new Map<string, Change>());
  const sending = useRef<Promise<boolean> | null>(null);

  const actions = useMemo(() => {
    const show = (cart: Cart) => {
      latest.current = cart;
      setSaved(cart);
    };
    const load = () =>
      api<Cart>("GET", "/cart").then(show, (error: unknown) => setProblem({ dishId: null, text: errorText(error) }));

    /** True if the server accepted at least one change. */
    async function send() {
      for (let accepted = false; ; ) {
        const next = waiting.current.entries().next().value;
        if (!next) return accepted;
        const [dish_id, { quantity }] = next;
        const refused = await api<Cart>("POST", "/cart/items", { dish_id, quantity, mode: "set" }).then(
          (cart) => show(cart),
          (error: unknown) => ({ text: errorText(error) }),
        );
        // Keep a newer tap on the same dish, so it is sent next.
        if (refused || waiting.current.get(dish_id)?.quantity === quantity) waiting.current.delete(dish_id);
        setChanges(new Map(waiting.current));
        if (!refused) accepted = true;
        else {
          setProblem({ dishId: dish_id, text: refused.text });
          await load(); // the answer may have been lost on the way, so ask what is true
        }
      }
    }

    return {
      show,
      load,
      /** One more or one less. `dish` lets a new dish show before the server answers. */
      change(dishId: string, by: 1 | -1, dish?: NewDish) {
        const before = waiting.current.get(dishId) ?? latest.current?.items.find((item) => item.dish_id === dishId);
        waiting.current.set(dishId, { quantity: Math.max(0, (before?.quantity ?? 0) + by), dish });
        setChanges(new Map(waiting.current));
        setProblem(null);
        return (sending.current ??= send().finally(() => (sending.current = null)));
      },
      /** Resolves when every tap has reached the server. */
      settled: async () => void (await sending.current),
    };
  }, []);
  useEffect(() => void actions.load(), [actions]);

  const cart = useMemo(() => saved && withChanges(saved, changes), [saved, changes]);
  return { cart, changes, problem, ...actions };
}

export type CartState = ReturnType<typeof useCart>;
