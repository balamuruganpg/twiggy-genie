import { motion, stagger } from "motion/react";
import { memo, useLayoutEffect, useRef, useState } from "react";
import type { Cart } from "./api.js";
import { Heat } from "./art.js";
import type { FoundDish } from "./chat-view.js";
import { dishPicture } from "./dish-picture.js";
import { DishMark } from "./DishMark.js";
import { lively, soft } from "./moves.js";
import { money } from "./rupees.js";
import { Stepper } from "./Thali.js";

export interface Table {
  cart: Cart | null;
  busy: boolean;
  /** `picture` is what flies to the thali. */
  add(dish: FoundDish, picture: HTMLImageElement | null): void;
  less(dishId: string): void;
}

const AT_FIRST = 3; // on a wide screen; a phone shows all of them in a row to swipe

/** The dishes a search really found, best of each restaurant first. */
export const Dishes = memo(function Dishes({ dishes, still, table }: { dishes: FoundDish[]; still: boolean; table: Table }) {
  const [all, setAll] = useState(false);
  const hidden = all ? 0 : dishes.length - AT_FIRST;
  return (
    <div className="found">
      <Cards dishes={dishes} all={all} still={still} table={table} />
      {hidden > 0 && <button className="more" onClick={() => setAll(true)}>Show {hidden} more</button>}
    </div>
  );
});

/** `all`: also those after the first three on a wide screen. */
export function Cards({ dishes, all, still, table }: { dishes: FoundDish[]; all: boolean; still: boolean; table: Table }) {
  const { cart, busy, add, less } = table;
  return (
    <motion.ul
      className={all ? "cards all" : "cards"} initial={still ? false : "hide"} animate="show" tabIndex={-1}
      variants={{ show: { transition: { delayChildren: stagger(0.12, { startDelay: 0.1 }) } } }}
    >
      {dishes.map((dish, i) => (
        <Card
          key={dish.id} dish={dish} tone={i % 3} busy={busy} add={add} less={less}
          quantity={cart?.items.find((item) => item.dish_id === dish.id)?.quantity ?? 0}
        />
      ))}
    </motion.ul>
  );
}

const rise = { hide: { opacity: 0, y: 40, rotate: 5 }, show: { opacity: 1, y: 0, rotate: 0, transition: soft } };
const spin = {
  hide: { rotate: -160, scale: 0.5 }, show: { rotate: 0, scale: 1, transition: lively }, over: { rotate: 40, scale: 1.07, transition: soft },
};

/** `memo`: adding one dish does not redraw all the others. */
const Card = memo(function Card({ dish, tone, quantity, busy, add, less }: { dish: FoundDish; tone: number; quantity: number } & Pick<Table, "busy" | "add" | "less">) {
  const picture = useRef<HTMLImageElement>(null);
  const buy = useRef<HTMLDivElement>(null);
  const tapped = useRef(false);
  const isOnThali = quantity > 0;
  // "Add" turns into "− 1 +" and back. The button that was pressed is gone, so its follower gets the focus.
  useLayoutEffect(() => {
    if (tapped.current && document.activeElement === document.body) buy.current?.querySelector<HTMLElement>("button:last-child")?.focus({ preventScroll: true });
    tapped.current = false;
  }, [isOnThali]);
  return (
    <motion.li className={dish.can_add ? `card tone${tone}` : "card blocked"} variants={rise} whileHover="over">
      <motion.div className="picture" variants={spin}><img ref={picture} src={dishPicture(dish.name)} alt="" /></motion.div>
      <h3><DishMark type={dish.veg_type} /> {dish.name}</h3>
      <p className="kitchen">{dish.restaurant.name}</p>
      <p className="facts">
        <span>{dish.rating} rated</span>
        <span>{dish.eta_is_approximate && "about "}{dish.eta_minutes} min</span>
        <Heat level={dish.spice_level} />
      </p>
      {dish.reasons.map((reason) => <p key={reason} className="reason">{reason.replace(" Warn the user first.", "")}</p>)}
      <div className="buy" ref={buy} onClick={() => (tapped.current = true)}>
        <strong>{money(dish.price)}</strong>
        {!dish.can_add ? null : !isOnThali
          ? <button className="add" aria-label={`Add ${dish.name}`} disabled={busy} onClick={() => add(dish, picture.current)}>Add</button>
          : <Stepper name={dish.name} quantity={quantity} disabled={busy} change={(by) => (by === 1 ? add(dish, picture.current) : less(dish.id))} />}
      </div>
    </motion.li>
  );
});
