import type { Cart } from "./api.js";
import { Placeholder } from "./Placeholder.js";
import { inRupees, money } from "./rupees.js";

export function CartPanel({ cart, busy, open, problem, setQuantity, onReview }: {
  cart: Cart | null;
  busy: boolean; // Genie may be changing the same cart
  open: boolean;
  problem: string | undefined;
  setQuantity(dishId: string, by: 1 | -1): void;
  onReview(): void;
}) {
  return (
    <aside className={open ? "cart open" : "cart"} aria-label="Cart">
      <h2>Your cart</h2>
      {!cart && !problem && <Placeholder label="Loading your cart" />}
      {cart && !cart.restaurant && (
        <p className="quiet">Nothing here yet. Ask Genie for something, or add a dish from Browse.</p>
      )}
      {cart?.restaurant && (
        <>
          <p className="from">{cart.restaurant.name}, {cart.restaurant.city}</p>
          <ul>
            {cart.items.map((item) => (
              <li key={item.dish_id} className="enter">
                <span className="name">{item.name}</span>
                <span key={item.line_total} className="amount changed">{money(item.line_total)}</span>
                <span className="stepper">
                  <button aria-label={`One less ${item.name}`} disabled={busy} onClick={() => setQuantity(item.dish_id, -1)}>−</button>
                  <output aria-label={`Quantity of ${item.name}`}><span key={item.quantity} className="changed">{item.quantity}</span></output>
                  <button aria-label={`One more ${item.name}`} disabled={busy} onClick={() => setQuantity(item.dish_id, 1)}>+</button>
                </span>
              </li>
            ))}
          </ul>
          <dl>
            <div><dt>Delivery</dt><dd>{cart.eta_minutes === null ? "…" : `${cart.eta_is_approximate ? "about " : ""}${cart.eta_minutes} min`}</dd></div>
            <div className="total"><dt>Total</dt><dd key={cart.total} className="changed">{money(cart.total)}</dd></div>
          </dl>
          {cart.warnings.map((warning) => <p key={warning} className="warning">{inRupees(warning)}</p>)}
          <button className="primary" disabled={busy} onClick={onReview}>Review order</button>
          <p className="quiet">Nothing is ordered until you say yes.</p>
        </>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </aside>
  );
}
