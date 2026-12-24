import { useCallback, useState } from "react";
import { api, errorText, type Order } from "./api.js";

/** One list for the Orders page and the "Order placed" cards in the chat, so they always agree. */
export function useOrders() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    try {
      setOrders((await api<{ orders: Order[] }>("GET", "/orders")).orders);
      setProblem("");
    } catch (error) {
      setProblem(errorText(error));
    }
  }, []);
  return { orders, problem, setProblem, load };
}

export type OrdersState = ReturnType<typeof useOrders>;
