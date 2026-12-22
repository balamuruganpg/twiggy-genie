import { useState } from "react";
import { errorText, money, type Cart } from "./api.js";

export function CartPanel({ cart, busy, open, setQuantity, onReview }: {
  cart: Cart | null;
  busy: boolean;
  open: boolean;
  setQuantity(dishId: string, quantity: number): Promise<void>;
  onReview(): void;
}) {
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  async function change(dishId: string, quantity: number) {
    setSaving(true);
    setProblem("");
    await setQuantity(dishId, quantity).catch((error: unknown) => setProblem(errorText(error)));
    setSaving(false);
  }
  const locked = busy || saving; // Genie may be changing the same cart

  return (
    <aside className={open ? "cart open" : "cart"} aria-label="Cart">
      <h2>Your cart</h2>
      {!cart?.restaurant ? (
        <p className="quiet">Nothing here yet. Ask Genie for something, or add a dish from Browse.</p>
      ) : (
        <>
          <p className="from">{cart.restaurant.name}, {cart.restaurant.city}</p>
          <ul>
            {cart.items.map((item) => (
              <li key={item.dish_id}>
                <span className="name">{item.name}</span>
                <span className="amount">{money(item.line_total)}</span>
                <span className="stepper">
                  <button aria-label={`One less ${item.name}`} disabled={locked} onClick={() => void change(item.dish_id, item.quantity - 1)}>−</button>
                  <output aria-label={`Quantity of ${item.name}`}>{item.quantity}</output>
                  <button aria-label={`One more ${item.name}`} disabled={locked} onClick={() => void change(item.dish_id, item.quantity + 1)}>+</button>
                </span>
              </li>
            ))}
          </ul>
          <dl>
            <div><dt>Delivery</dt><dd>{cart.eta_is_approximate && "about "}{cart.eta_minutes} min</dd></div>
            <div className="total"><dt>Total</dt><dd>{money(cart.total)}</dd></div>
          </dl>
          {cart.warnings.map((warning) => <p key={warning} className="warning">{warning}</p>)}
          <button className="primary" disabled={locked} onClick={onReview}>Review order</button>
          <p className="quiet">Nothing is ordered until you say yes.</p>
        </>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </aside>
  );
}
