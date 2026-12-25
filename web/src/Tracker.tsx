import { motion } from "motion/react";
import { useState } from "react";
import { clock, type Order } from "./api.js";
import { dishPicture } from "./dish-picture.js";
import { lively, soft, Tick } from "./moves.js";
import { Plate } from "./Plate.js";
import { money } from "./rupees.js";
import { stageOf, STAGES, statusLabel } from "./track.js";

/** An order as a card in the chat or on the Orders page. It keeps changing while the order moves. */
export function OrderCard({ order, ahead, still, inList = false, onCancel }: {
  order: Order;
  ahead: number;
  still: boolean;
  inList?: boolean; // on the Orders page: says where the order is, and what is in it
  onCancel(id: string): Promise<string>;
}) {
  if (order.cancelled_at) {
    return (
      <div className="receipt cancelled">
        <h2>Cancelled</h2>
        <p>{order.restaurant.name}, {money(order.total)}. Cancelled at {clock(order.cancelled_at)}. It will not be delivered.</p>
      </div>
    );
  }
  const arrived = order.status === "DELIVERED";
  return (
    <div className="receipt placed">
      <motion.h2
        key={String(arrived)} initial={still ? false : { opacity: 0, scale: 0.6, rotate: -5 }} animate={{ opacity: 1, scale: 1, rotate: 0 }}
        transition={{ ...lively, delay: arrived ? 0.2 : 0.6 }}
      >
        {inList ? statusLabel(order) : arrived ? "It’s here. Dig in!" : "Order placed!"}
      </motion.h2>
      <p>{order.restaurant.name}, {money(order.total)}. Quoted for {clock(order.estimated_delivery_at)}.</p>
      <div className="on-phone"><Plate bowls={order.items} order={{ order, ahead }} /></div>
      <Stages order={order} />
      {inList && <Lines items={order.items} />}
      <CancelOrder order={order} onCancel={onCancel} />
      <p className="quiet">{order.demo_note}</p>
    </div>
  );
}

/** What is in an order, with its pictures. */
export const Lines = ({ items }: { items: Pick<Order["items"][number], "dish_id" | "name" | "quantity" | "line_total">[] }) => (
  <ul>
    {items.map((line) => (
      <li key={line.dish_id}><img src={dishPicture(line.name)} alt="" /><span>{line.quantity} × {line.name}</span><b>{money(line.line_total)}</b></li>
    ))}
  </ul>
);

function Stages({ order }: { order: Order }) {
  const stage = stageOf(order);
  return (
    <ol className="stages">
      {STAGES.map(([status, label], i) => {
        const at = order.timeline.find((step) => step.status === status)?.at;
        return (
          <li key={status} className={stage >= i ? "reached" : stage === i - 1 ? "next" : undefined} aria-current={stage === i ? "step" : undefined}>
            <span className="dot">{stage >= i ? <Tick key="done" /> : <i />}</span>
            <span>{label}{stage >= i && at && <time dateTime={at}>{clock(at)}</time>}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Only while the server allows it, and only after a second tap. */
function CancelOrder({ order, onCancel }: { order: Order; onCancel(id: string): Promise<string> }) {
  const [step, setStep] = useState<"idle" | "sure" | "sending">("idle");
  const [problem, setProblem] = useState("");
  async function cancel() {
    setStep("sending");
    setProblem(await onCancel(order.order_id));
    setStep("idle");
  }
  return (
    <>
      {order.can_cancel && step === "idle" && <button className="plain" onClick={() => setStep("sure")}>Cancel order</button>}
      {order.can_cancel && step !== "idle" && (
        <motion.div className="options" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={soft}>
          <button className="go" disabled={step === "sending"} onClick={() => void cancel()}>{step === "sending" ? "Cancelling" : "Yes, cancel it"}</button>
          <button className="plain" disabled={step === "sending"} onClick={() => setStep("idle")}>Keep the order</button>
        </motion.div>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </>
  );
}
