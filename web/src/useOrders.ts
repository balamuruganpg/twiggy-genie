import { useCallback, useEffect, useState } from "react";
import { api, errorText, type Order } from "./api.js";
import { isActive } from "./track.js";

/** One list for the Orders page, the thali and the cards in the chat, so they always agree. */
export function useOrders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [ahead, setAhead] = useState(0); // the server's clock minus ours, in ms
  const [problem, setProblem] = useState("");
  const [attempt, setAttempt] = useState(0);

  const load = useCallback(async () => {
    try {
      setOrders((await api<{ orders: Order[] }>("GET", "/orders")).orders);
      setProblem("");
    } catch (error) {
      setProblem(errorText(error));
    }
  }, []);
  /** An order that was just placed or cancelled, without asking for the whole list again. */
  const put = useCallback((order: Order) => {
    setOrders((old) => [order, ...(old ?? []).filter((o) => o.order_id !== order.order_id)]
      .sort((a, b) => b.placed_at.localeCompare(a.placed_at)));
  }, []);
  /** Answers with what went wrong, or with nothing. */
  const cancel = useCallback(async (id: string) => {
    try {
      put(await api<Order>("POST", `/orders/${id}/cancel`, {}));
      return "";
    } catch (error) {
      await load(); // cooking may have started meanwhile
      return errorText(error);
    }
  }, [load, put]);

  // While an order is on its way, the server tells us about each step the moment it happens.
  const isLive = orders?.some(isActive) ?? false;
  useEffect(() => {
    if (!isLive) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const source = new EventSource("/api/orders/live"); // comes back by itself after a lost connection
    source.onmessage = (event: MessageEvent<string>) => {
      const news = JSON.parse(event.data) as { now: string; orders: Order[] };
      setAhead(Date.parse(news.now) - Date.now());
      setOrders(news.orders);
    };
    source.onerror = () => {
      // The server refused, and then a browser does not try again. Ask the ordinary way meanwhile.
      if (source.readyState !== EventSource.CLOSED) return;
      void load();
      retry = setTimeout(() => setAttempt((n) => n + 1), 5_000);
    };
    return () => {
      source.close();
      clearTimeout(retry);
    };
  }, [isLive, attempt, load]);

  return { orders, ahead, problem, load, put, cancel };
}

export type OrdersState = ReturnType<typeof useOrders>;
