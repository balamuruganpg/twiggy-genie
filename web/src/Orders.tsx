import { useCallback, useEffect, useState } from "react";
import { api, clock, errorText, money, type Order } from "./api.js";

const STEPS: Record<string, string> = {
  PLACED: "Placed", ACCEPTED: "Accepted", PREPARING: "Cooking",
  OUT_FOR_DELIVERY: "On the way", DELIVERED: "Delivered", CANCELLED: "Cancelled",
};
const isActive = (order: Order) => order.status !== "DELIVERED" && order.status !== "CANCELLED";

export function Orders() {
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
  useEffect(() => void load(), [load]);

  const live = orders?.some(isActive) ?? false;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void load(), 5_000);
    return () => clearInterval(timer);
  }, [live, load]);

  async function cancel(id: string) {
    const failure = await api("POST", `/orders/${id}/cancel`, {}).then(() => "", errorText);
    await load();
    if (failure) setProblem(failure);
  }

  return (
    <section className="page">
      <h1>Orders</h1>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!orders && !problem && <p className="quiet">Loading orders…</p>}
      {orders?.length === 0 && <p>No orders yet. Tell Genie what you feel like.</p>}
      {orders?.[0] && <p className="quiet">{orders[0].demo_note}</p>}
      {orders?.map((order) => (
        <article key={order.order_id} className="order">
          <h2>{order.restaurant.name}<span>{money(order.total)}</span></h2>
          <p className="quiet">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
          {order.cancelled_at && <p><strong>Cancelled</strong> at {clock(order.cancelled_at)}. It will not be delivered.</p>}
          {isActive(order) && <p className="quiet">Quoted delivery: {clock(order.estimated_delivery_at)}.</p>}
          <ol className="timeline" hidden={order.cancelled_at !== null}>
            {order.timeline.map((step) => {
              const reached = new Date(step.at).getTime() <= Date.now();
              return (
                <li key={step.status} className={reached ? "reached" : ""} aria-current={step.status === order.status ? "step" : undefined}>
                  {STEPS[step.status] ?? step.status}<time dateTime={step.at}>{clock(step.at)}</time>
                </li>
              );
            })}
          </ol>
          {order.can_cancel && <button onClick={() => void cancel(order.order_id)}>Cancel order</button>}
        </article>
      ))}
    </section>
  );
}
