import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { Order } from "./api.js";
import { Lid, Scooter } from "./art.js";
import { dishPicture } from "./dish-picture.js";
import { leaving, lively, secondsInAir, soft } from "./moves.js";
import { progress } from "./track.js";

export interface Bowl { dish_id: string; name: string; quantity: number }
const MOST_BOWLS = 7;
const BOWL = 42; // how wide a bowl is, in percent of the plate
/** For one bowl, two bowls and so on: how far from the middle, and how big. */
const ROOM = [[0, 1.35], [21, 0.95], [23, 0.92], [25, 0.82], [27, 0.72], [29, 0.66], [30, 0.6]] as const;

function spot(index: number, count: number) {
  const [far, scale] = ROOM[count - 1]!;
  const around = count === MOST_BOWLS ? count - 1 : count; // the seventh stands in the middle
  const turn = ((index / around) * 2 - (count === 2 ? 1 : 0.5)) * Math.PI;
  const out = index === around ? 0 : far;
  const share = (percent: number) => `${((percent / BOWL) * 100).toFixed(1)}%`;
  return { x: share(Math.cos(turn) * out), y: share(Math.sin(turn) * out), scale };
}

interface Props {
  bowls: Bowl[];
  order?: { order: Order; ahead: number } | undefined; // covered, with the rider on the rim
  plate?: Ref<HTMLDivElement>;
  children?: ReactNode; // the ideas of an empty chat
}

/** The steel thali: what is in the cart stands on it, and an order travels around it. */
export function Plate({ bowls, order, plate, children }: Props) {
  const shown = bowls.length > MOST_BOWLS ? bowls.slice(0, MOST_BOWLS - 1) : bowls;
  const more = bowls.length - shown.length;
  const count = shown.length + (more > 0 ? 1 : 0);
  const pieces = bowls.reduce((sum, bowl) => sum + bowl.quantity, 0);
  const [first] = useState(pieces); // what was there from the beginning does not drop in
  return (
    <div className="thali" ref={plate}>
      <motion.div
        key={pieces} className="steel" initial={pieces === first || pieces === 0 ? false : { scale: 0.94 }} animate={{ scale: 1 }}
        transition={{ type: "spring", visualDuration: 0.4, bounce: 0.6, delay: Math.max(0, ...bowls.map((b) => secondsInAir(b.dish_id))) }}
      />
      <AnimatePresence initial={false}>
        {shown.map((bowl, i) => <Served key={bowl.dish_id} bowl={bowl} {...spot(i, count)} />)}
        {more > 0 && (
          <motion.b key="more" className="others" initial={{ opacity: 0 }} animate={{ opacity: 1, ...spot(MOST_BOWLS - 1, count) }} exit={{ opacity: 0 }}>
            +{more}
          </motion.b>
        )}
        {children}
      </AnimatePresence>
      {order && <OnItsWay key={order.order.order_id} {...order} />}
    </div>
  );
}

function Served({ bowl, x, y, scale }: { bowl: Bowl; x: string; y: string; scale: number }) {
  // Appears when its flying picture lands. A dish that Genie added drops in at once.
  const landing = { ...lively, delay: secondsInAir(bowl.dish_id) };
  const [quantity, setQuantity] = useState(bowl.quantity); // the badge also waits for the landing
  useEffect(() => {
    const timer = setTimeout(() => setQuantity(bowl.quantity), secondsInAir(bowl.dish_id) * 1000);
    return () => clearTimeout(timer);
  }, [bowl.dish_id, bowl.quantity]);
  return (
    <motion.div
      className="served" initial={{ opacity: 0, x, y, scale: 0, rotate: -90 }} animate={{ opacity: 1, x, y, scale, rotate: 0 }}
      exit={leaving({ opacity: 0, scale: 0, transition: { duration: 0.2 } })}
      transition={{ x: soft, y: soft, default: landing, opacity: { duration: 0.15, delay: landing.delay } }}
    >
      <img src={dishPicture(bowl.name)} alt="" />
      {quantity > 1 && <motion.b key={quantity} initial={{ scale: 1.7 }} animate={{ scale: 1 }} transition={lively}>{quantity}</motion.b>}
    </motion.div>
  );
}

const JUST_NOW_MS = 8_000;
const EVERY_MS = 3_000;

/** The lid lands, the rider goes round, and the lid lifts when the order is there. */
function OnItsWay({ order, ahead }: { order: Order; ahead: number }) {
  const [now, setNow] = useState(() => Date.now() + ahead);
  const [isNew] = useState(() => order.status === "PLACED" && now - Date.parse(order.placed_at) < JUST_NOW_MS);
  const before = useRef(order.status);
  const arrived = order.status === "DELIVERED";
  useEffect(() => {
    setNow(Date.now() + ahead);
    if (arrived) return;
    const timer = setInterval(() => setNow(Date.now() + ahead), EVERY_MS);
    return () => clearInterval(timer);
  }, [ahead, arrived, order.status]);
  return (
    <>
      <AnimatePresence initial={isNew}>
        {!arrived && (
          <motion.div
            className="lid" initial={{ opacity: 0, y: -260, scale: 1.5, rotate: -30 }}
            animate={{ opacity: 1, y: 0, scale: 1, rotate: 0, transition: { ...lively, delay: 0.2 } }}
            exit={leaving({ opacity: 0, y: -320, x: 120, rotate: 50, transition: { duration: 0.8, ease: [0.5, 0, 0.8, 0.5] } })}
          >
            <Lid />
          </motion.div>
        )}
      </AnimatePresence>
      <Ring part={progress(order, now)} isNew={isNew} arrived={arrived} />
      {isNew && !arrived && <Burst delay={0.6} />}
      {arrived && before.current !== "DELIVERED" && <Burst delay={0.1} />}
    </>
  );
}

function Ring({ part, isNew, arrived }: { part: number; isNew: boolean; arrived: boolean }) {
  const reduced = useReducedMotion();
  const [starting, setStarting] = useState(isNew);
  useEffect(() => setStarting(false), []);
  const move = reduced ? { duration: 0 } : { type: "spring", visualDuration: 1, bounce: 0.1, delay: starting ? 0.7 : 0 } as const;
  return (
    <div className="ring" aria-hidden="true">
      <svg viewBox="0 0 200 200">
        <circle cx="100" cy="100" r="95" fill="none" stroke="#ffffff90" strokeWidth="7" />
        <motion.circle
          cx="100" cy="100" r="95" fill="none" stroke="var(--chilli)" strokeWidth="7" strokeLinecap="round" transform="rotate(-90 100 100)"
          initial={isNew ? { pathLength: 0 } : false} animate={{ pathLength: part }} transition={move}
        />
      </svg>
      <motion.div
        className="rider" initial={isNew ? { rotate: 0, opacity: 0 } : false}
        animate={{ rotate: part * 360, opacity: arrived ? 0 : 1 }} transition={move}
      >
        <motion.span initial={isNew ? { rotate: 0 } : false} animate={{ rotate: part * -360 }} transition={move}><Scooter /></motion.span>
      </motion.div>
    </div>
  );
}

const BITS = Array.from({ length: 22 }, (_, i) => {
  const angle = (i / 22) * Math.PI * 2 + (i % 3) * 0.1, far = 620 + (i % 4) * 130;
  return { x: `${Math.cos(angle) * far}%`, y: `${Math.sin(angle) * far}%`, rotate: 200 + i * 30 };
});
/** Leaves and spices thrown out from the rim. */
const Burst = ({ delay }: { delay: number }) => (
  <div className="burst" aria-hidden="true">
    {BITS.map((to, i) => (
      <motion.i
        key={i} className={`bit${i % 4}`} initial={{ opacity: 0, x: 0, y: 0, scale: 0.4, rotate: 0 }}
        animate={{ opacity: [0, 1, 1, 0], scale: 1, ...to }}
        transition={{ duration: 1.1, delay, ease: [0.1, 0.7, 0.3, 1], opacity: { duration: 1.1, delay, times: [0, 0.05, 0.6, 1] } }}
      />
    ))}
  </div>
);
