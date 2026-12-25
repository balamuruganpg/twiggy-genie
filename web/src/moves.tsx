// The movements that several parts of the page share. People who asked their device for less
// motion get fades: MotionConfig in App.tsx stops everything that travels, turns or grows.
import { animate, motion, useReducedMotion, type TargetAndTransition } from "motion/react";
import { useEffect, useRef } from "react";
import { money } from "./rupees.js";

export const soft = { type: "spring", visualDuration: 0.45, bounce: 0.35 } as const;
export const lively = { type: "spring", visualDuration: 0.55, bounce: 0.45 } as const;

const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** How something leaves. With less motion it fades where it is, instead of jumping away first. */
export const leaving = (how: TargetAndTransition): TargetAndTransition =>
  calm.matches ? { opacity: 0, transition: { duration: 0.2 } } : how;

/** How an idea answers the pointer. With less motion a press dims it, and nothing grows. */
export const touch = calm.matches
  ? { whileTap: { opacity: 0.7, transition: { duration: 0.08 } } }
  : { whileHover: { scale: 1.07, transition: soft }, whileTap: { scale: 0.93, transition: { duration: 0.08 } } };

/** An amount that counts to its new value. Screen readers get the final one at once. */
export function Amount({ value }: { value: number }) {
  const number = useRef<HTMLSpanElement>(null);
  const shown = useRef(value);
  useEffect(() => {
    const show = (rupees: number) => {
      shown.current = rupees;
      if (number.current) number.current.textContent = money(rupees);
    };
    if (calm.matches || shown.current === value) return show(value);
    const run = animate(shown.current, value, {
      duration: 0.75, ease: [0.2, 0.8, 0.2, 1],
      onUpdate: (rupees) => show(rupees === value ? value : Math.round(rupees)),
    });
    return () => run.stop();
  }, [value]);
  return <><span className="hidden-text">{money(value)}</span><span ref={number} aria-hidden="true">{money(shown.current)}</span></>;
}

const landings = new Map<string, number>(); // dish id: when its picture reaches the thali
/** Seconds until a dish that is in the air lands. */
export const secondsInAir = (dishId: string) =>
  Math.max(0, ((landings.get(dishId) ?? 0) - performance.now()) / 1000);

/** Throws a dish's picture in an arc onto the thali. Only for the eye: the cart changed already. */
export function fly(dishId: string, picture: HTMLImageElement, plate: Element) {
  if (calm.matches) return;
  const from = picture.getBoundingClientRect(), to = plate.getBoundingClientRect();
  const x = to.x + to.width / 2 - (from.x + from.width / 2), y = to.y + to.height / 2 - (from.y + from.height / 2);
  const size = Math.min(1, Math.max(0.2, (to.width * 0.42) / from.width));
  const duration = 850;
  landings.set(dishId, performance.now() + duration * 0.92);
  const [across, up] = [document.createElement("div"), document.createElement("div")];
  const image = picture.cloneNode() as HTMLImageElement;
  across.className = "flying";
  Object.assign(across.style, { left: `${from.x}px`, top: `${from.y}px`, width: `${from.width}px` });
  up.append(image);
  across.append(up);
  document.body.append(across);
  const top = Math.min(0, y) - Math.min(150, innerHeight * 0.14);
  const all = { duration, fill: "forwards" } as const;
  across.animate([{ transform: "none" }, { transform: `translateX(${x}px)` }], { ...all, easing: "cubic-bezier(.4,.1,.6,.9)" });
  up.animate([
    { transform: "none", easing: "cubic-bezier(.15,.7,.5,1)" },
    { transform: `translateY(${top}px)`, offset: 0.45, easing: "cubic-bezier(.5,0,.85,.4)" },
    { transform: `translateY(${y}px)` },
  ], all);
  image.animate([
    { transform: "none" }, { transform: "scale(1.12) rotate(200deg)", offset: 0.35 }, { transform: `scale(${size}) rotate(540deg)` },
  ], all).onfinish = () => across.remove();
}

/** The ring closes and becomes a tick, or a cross. `still`: it was finished before. */
export function Tick({ ok = true, still = false }: { ok?: boolean; still?: boolean }) {
  const reduced = useReducedMotion();
  const quiet = still || reduced === true;
  return (
    <svg className={ok ? "tick" : "tick failed"} viewBox="0 0 28 28" role="img" aria-label={ok ? "Done" : "Did not work"}>
      {!quiet && (
        <motion.circle
          cx="14" cy="14" r="11" fill="none" stroke="var(--chilli)" strokeWidth="4" strokeLinecap="round"
          initial={{ pathLength: 0.25, rotate: -90 }} animate={{ pathLength: 1, rotate: 270, opacity: 0 }}
          transition={{ duration: 0.42, ease: "easeInOut", opacity: { delay: 0.42, duration: 0.05 } }}
        />
      )}
      <motion.circle
        cx="14" cy="14" r="13" className="disc" initial={quiet ? false : { scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", visualDuration: 0.3, bounce: 0.6, delay: 0.36 }}
      />
      <motion.path
        d={ok ? "M8 14.5l4.2 4.2L20.5 10" : "M9.5 9.5l9 9M18.5 9.5l-9 9"} className="sign"
        initial={quiet ? false : { pathLength: 0, opacity: 0 }} animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: 0.25, delay: 0.46, opacity: { delay: 0.44, duration: 0.01 } }}
      />
    </svg>
  );
}
