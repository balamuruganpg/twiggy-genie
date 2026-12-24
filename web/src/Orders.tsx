import { memo, useEffect } from "react";
import { clock } from "./api.js";
import { Placeholder } from "./Placeholder.js";
import { money } from "./rupees.js";
import { isActive } from "./track.js";
import { CancelOrder, Stages } from "./Tracker.js";
import type { OrdersState } from "./useOrders.js";

export const Orders = memo(function Orders({ orders, problem, load, cancel }: OrdersState) {
  useEffect(() => void load(), [load]); // each time the page is opened; the old list stays meanwhile
  return (
    <section className="view"><div className="page">
      <h1>Orders</h1>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!orders && !problem && <Placeholder label="Loading your orders" cards={2} lines={4} />}
      {orders?.length === 0 && <p>No orders yet. Tell Genie what you feel like.</p>}
      {orders?.[0] && <p className="quiet">{orders[0].demo_note}</p>}
      {orders?.map((order) => (
        <article key={order.order_id} className="order">
          <h2>{order.restaurant.name}<span>{money(order.total)}</span></h2>
          <p className="quiet">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
          {order.cancelled_at && <p><strong>Cancelled</strong> at {clock(order.cancelled_at)}. It will not be delivered.</p>}
          {isActive(order) && <p className="quiet">Quoted for {clock(order.estimated_delivery_at)}.</p>}
          {!order.cancelled_at && <Stages order={order} />}
          <CancelOrder order={order} onCancel={cancel} />
        </article>
      ))}
    </div></section>
  );
});
