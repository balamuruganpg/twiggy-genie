import { motion, stagger } from "motion/react";
import { memo, useRef, useState } from "react";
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
      <motion.ul
        className={all ? "cards all" : "cards"} initial={still ? false : "hide"} animate="show" tabIndex={-1}
        variants={{ show: { transition: { delayChildren: stagger(0.12, { startDelay: 0.1 }) } } }}
      >
        {dishes.map((dish, i) => <Card key={dish.id} dish={dish} tone={i % 3} table={table} />)}
      </motion.ul>
      {hidden > 0 && <button className="more" onClick={() => setAll(true)}>Show {hidden} more</button>}
    </div>
  );
});

const rise = { hide: { opacity: 0, y: 40, rotate: 5 }, show: { opacity: 1, y: 0, rotate: 0, transition: soft } };
const spin = {
  hide: { rotate: -160, scale: 0.5 }, show: { rotate: 0, scale: 1, transition: lively }, over: { rotate: 40, scale: 1.07, transition: soft },
};

function Card({ dish, tone, table: { cart, busy, add, less } }: { dish: FoundDish; tone: number; table: Table }) {
  const picture = useRef<HTMLImageElement>(null);
  const quantity = cart?.items.find((item) => item.dish_id === dish.id)?.quantity ?? 0;
  return (
    <motion.li className={`card tone${tone}`} variants={rise} whileHover="over">
      <motion.div className="picture" variants={spin}><img ref={picture} src={dishPicture(dish.name)} alt="" /></motion.div>
      <h3><DishMark type={dish.veg_type} /> {dish.name}</h3>
      <p className="kitchen">{dish.restaurant.name}</p>
      <p className="facts">
        <span>{dish.rating} rated</span>
        <span>{dish.eta_is_approximate && "about "}{dish.eta_minutes} min</span>
        <Heat level={dish.spice_level} />
      </p>
      {dish.reasons.map((reason) => <p key={reason} className="reason">{reason}</p>)}
      <div className="buy">
        <strong>{money(dish.price)}</strong>
        {quantity === 0
          ? <button className="add" aria-label={`Add ${dish.name}`} disabled={busy} onClick={() => add(dish, picture.current)}>Add</button>
          : <Stepper name={dish.name} quantity={quantity} disabled={busy} change={(by) => (by === 1 ? add(dish, picture.current) : less(dish.id))} />}
      </div>
    </motion.li>
  );
}
