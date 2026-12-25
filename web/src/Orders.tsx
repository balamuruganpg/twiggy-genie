import { memo, useEffect } from "react";
import { moment, type Order } from "./api.js";
import { Tick } from "./moves.js";
import { Placeholder } from "./Placeholder.js";
import { Plate } from "./Plate.js";
import { money } from "./rupees.js";
import { isActive } from "./track.js";
import { OrderCard } from "./Tracker.js";
import type { OrdersState } from "./useOrders.js";

/** Orders on their way as in the chat, and every older one as the thali it was. */
export const Orders = memo(function Orders({ orders, ahead, problem, load, cancel }: OrdersState) {
  useEffect(() => void load(), [load]); // each time the page is opened; the old list stays meanwhile
  return (
    <section className="view"><div className="page">
      <h1>Orders</h1>
      {problem && <p className="notice problem" role="alert">{problem}</p>}
      {!orders && !problem && <Placeholder label="Loading your orders" cards={2} lines={4} />}
      {orders?.length === 0 && (
        <div className="receipt past"><div className="small"><Plate bowls={[]} /></div><p>No orders yet. Tell Genie what you feel like.</p></div>
      )}
      {orders && orders.length > 0 && (
        <ul className="list">
          {orders.map((order) => (
            <li key={order.order_id}>
              {isActive(order) ? <OrderCard order={order} ahead={ahead} still inList onCancel={cancel} /> : <PastOrder order={order} />}
            </li>
          ))}
        </ul>
      )}
    </div></section>
  );
});

function PastOrder({ order }: { order: Order }) {
  const arrived = order.timeline.find((step) => step.status === "DELIVERED")?.at;
  return (
    <article className={order.cancelled_at ? "receipt past off" : "receipt past"}>
      <div className="small"><Plate bowls={order.items} /></div>
      <div>
        <h2>{order.restaurant.name}</h2>
        <p>{order.items.map((item) => `${item.quantity} × ${item.name}`).join(", ")}</p>
        <p className="outcome">
          <Tick still ok={!order.cancelled_at} />
          {order.cancelled_at ? `Cancelled ${moment(order.cancelled_at)}` : `Delivered ${moment(arrived ?? order.estimated_delivery_at)}`}
        </p>
      </div>
      <strong>{money(order.total)}</strong>
    </article>
  );
}
