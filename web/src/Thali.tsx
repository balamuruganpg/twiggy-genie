import { AnimatePresence, motion } from "motion/react";
import { useState, type RefObject } from "react";
import { clock, type Cart, type Order } from "./api.js";
import { dishPicture } from "./dish-picture.js";
import { Amount, leaving, lively, soft, touch } from "./moves.js";
import { Plate } from "./Plate.js";
import { inRupees, money } from "./rupees.js";
import { statusLabel } from "./track.js";
import type { CartProblem } from "./useCart.js";

export const IDEAS = [
  { ask: "Spicy veg biryani under ₹300", dish: "Veg Dum Biryani" },
  { ask: "Light Jain lunch", dish: "Millet Khichdi" },
  { ask: "Dessert that arrives in 30 minutes", dish: "Gulab Jamun" },
  { ask: "Mujhe kuch teekha khana hai", dish: "Chilli Paneer" },
];

export type Scene = "ideas" | "cart" | "order";
interface Props {
  scene: Scene;
  isReviewing: boolean; // the preview is open in the chat
  cart: Cart | null;
  order: Order | undefined;
  ahead: number; // the server's clock minus ours, in ms
  busy: boolean; // Genie may be changing the same cart
  problem: CartProblem | null;
  plate: RefObject<HTMLDivElement | null>;
  onAsk(text: string): void;
  setQuantity(dishId: string, by: 1 | -1): void;
  onEmpty(): void;
  onReview(): void;
  onClear(): void;
}

/** One plate for the whole visit: first ideas, then the cart, then the order on its way. */
export function Thali({ scene, isReviewing, cart, order, ahead, busy, problem, plate, onAsk, setQuantity, onEmpty, onReview, onClear }: Props) {
  const [open, setOpen] = useState(false); // on a phone, the lines of the cart unfold from the bar
  const items = cart?.items ?? [];
  const isOpen = open && scene === "cart" && items.length > 0;
  return (
    <motion.aside
      layout layoutDependency={scene} transition={{ type: "spring", visualDuration: 0.55, bounce: 0.2 }}
      className={isOpen ? "table open" : "table"} aria-label={scene === "ideas" ? "Ideas" : scene === "order" ? "Your order" : "Your thali"}
    >
      {problem && (
        <motion.div className="problem" role="alert" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={soft}>
          <p>{problem.text}</p>
          {problem.otherKitchen && items.length > 0 && <button disabled={busy} onClick={onEmpty}>Empty the thali</button>}
        </motion.div>
      )}
      <motion.div layout="size" layoutDependency={scene} className="plate-box" transition={{ type: "spring", visualDuration: 0.55, bounce: 0.2 }}>
        <Plate
          plate={plate} bowls={scene === "ideas" ? [] : scene === "order" && order ? order.items : items}
          order={scene === "order" && order ? { order, ahead } : undefined}
        >
          {scene === "ideas" && IDEAS.map((idea, i) => (
            <motion.button
              key={idea.ask} className={`idea at${i}`} disabled={busy} onClick={() => onAsk(idea.ask)}
              initial={{ opacity: 0, y: -40, scale: 0.6, rotate: -50 }}
              animate={{ opacity: 1, y: 0, scale: 1, rotate: 0, transition: { ...lively, delay: 0.2 + i * 0.14 } }}
              exit={leaving({ opacity: 0, scale: 0.5, x: i % 2 ? 120 : -120, rotate: i % 2 ? 90 : -90, transition: { duration: 0.35, delay: i * 0.03 } })}
              {...touch}
            >
              <img src={dishPicture(idea.dish)} alt="" /><span>{idea.ask}</span>
            </motion.button>
          ))}
        </Plate>
      </motion.div>
      {scene === "cart" && (
        <div className="bill">
          {items.length > 0 && cart ? (
            <>
              <h2>{cart.restaurant?.name}</h2>
              <ul id="cart-lines">
                <AnimatePresence initial={false}>
                  {items.map((item) => (
                    <motion.li key={item.dish_id} initial={{ opacity: 0, x: 32 }} animate={{ opacity: 1, x: 0 }} transition={soft}>
                      <span>{item.name}</span>
                      <Stepper name={item.name} quantity={item.quantity} disabled={busy} change={(by) => setQuantity(item.dish_id, by)} />
                      <b>{money(item.line_total)}</b>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
              {!isReviewing && cart.warnings.map((warning) => <p key={warning} className="warning">{inRupees(warning)}</p>)}
              <div className="pay">
                {isReviewing ? <p>Your order is in the chat and waits for your yes.</p> : (
                  <p>
                    <strong><Amount value={cart.total} /></strong>
                    <small>{cart.eta_minutes === null ? "Counting the minutes" : `${cart.eta_is_approximate ? "about " : ""}${cart.eta_minutes} min to you`}</small>
                  </p>
                )}
                <button className="edit" aria-expanded={isOpen} aria-controls="cart-lines" onClick={() => setOpen(!open)}>{isOpen ? "Close" : "Edit"}</button>
                {!isReviewing && <button className="go" disabled={busy} onClick={() => { setOpen(false); onReview(); }}>Review order</button>}
              </div>
              {!isReviewing && <p className="promise">Nothing is ordered until you say yes.</p>}
            </>
          ) : <p className="empty">{cart ? "Your thali is empty. Add a dish and it lands here." : problem ? "Your thali could not be loaded." : "Loading your thali"}</p>}
        </div>
      )}
      {scene === "order" && order && (
        <motion.div className="bill moving" initial={{ opacity: 0, y: 40 }} animate={{ opacity: 1, y: 0 }} transition={soft}>
          <p role="status"><strong>{statusLabel(order)}</strong><small>{order.restaurant.name}, {money(order.total)}. Quoted for {clock(order.estimated_delivery_at)}.</small></p>
          {order.status === "DELIVERED" && <button className="go" aria-label="Clear the thali" onClick={onClear}>Clear</button>}
        </motion.div>
      )}
    </motion.aside>
  );
}

export function Stepper({ name, quantity, disabled, change }: { name: string; quantity: number; disabled: boolean; change(by: 1 | -1): void }) {
  return (
    <span className="stepper">
      <button aria-label={`One less ${name}`} disabled={disabled} onClick={() => change(-1)}>−</button>
      <output aria-label={`Quantity of ${name}`}><span key={quantity} className="changed">{quantity}</span></output>
      <button aria-label={`One more ${name}`} disabled={disabled} onClick={() => change(1)}>+</button>
    </span>
  );
}
