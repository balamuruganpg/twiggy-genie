// Drawings that belong to the page itself. The dishes are in food/.
import { useId } from "react";

/** The banana leaf under everything. */
export function Leaf() {
  return (
    <svg className="leaf" viewBox="0 0 1000 520" aria-hidden="true">
      <path d="M10 270C120 60 420-10 700 40C860 70 960 170 995 262C940 380 800 480 600 500C330 525 110 440 10 270Z" fill="#0b7a45" />
      <path d="M10 270C330 236 700 236 995 262C940 380 800 480 600 500C330 525 110 440 10 270Z" fill="#096a3b" />
      {Array.from({ length: 17 }, (_, i) => {
        const x = 90 + i * 52, bend = Math.abs(i - 9) * 7;
        return (
          <path
            key={i} d={`M${x} 258Q${x + 44} 150 ${x + 96} ${70 + bend}M${x} 262Q${x + 44} 370 ${x + 88} ${462 - bend}`}
            fill="none" stroke="#2fa866" strokeWidth="3" opacity=".55"
          />
        );
      })}
      <path d="M0 270C330 246 700 246 1000 262" stroke="#a8dc7a" strokeWidth="9" fill="none" strokeLinecap="round" />
    </svg>
  );
}

/** The steel cover that keeps an order warm until it arrives. */
export function Lid() {
  const id = useId(); // two lids on one page must not share their colours, or hiding one empties the other
  return (
  <svg viewBox="0 0 200 200" aria-hidden="true">
    <defs>
      <linearGradient id={`${id}lid`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#fff" /><stop offset=".3" stopColor="#c4ccd4" /><stop offset=".5" stopColor="#f7f9fb" />
        <stop offset=".72" stopColor="#a9b3bd" /><stop offset="1" stopColor="#dfe5ea" />
      </linearGradient>
      <radialGradient id={`${id}knob`} cx=".35" cy=".3"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#7d8892" /></radialGradient>
    </defs>
    <circle cx="100" cy="100" r="98" fill={`url(#${id}lid)`} />
    <circle cx="100" cy="100" r="84" fill="none" stroke="#8b96a0" strokeWidth="1.5" opacity=".6" />
    <circle cx="100" cy="100" r="60" fill="none" stroke="#fff" strokeWidth="5" opacity=".6" />
    <circle cx="100" cy="100" r="56" fill="none" stroke="#8b96a0" strokeWidth="1.5" opacity=".5" />
    <path d="M36 68A72 72 0 0 1 84 30" fill="none" stroke="#fff" strokeWidth="9" strokeLinecap="round" opacity=".9" />
    <circle cx="103" cy="106" r="19" fill="#2a1033" opacity=".25" />
    <circle cx="100" cy="100" r="18" fill={`url(#${id}knob)`} />
  </svg>
);
}

export const Scooter = () => (
  <svg viewBox="0 0 64 64" aria-hidden="true">
    <circle cx="17" cy="46" r="8" fill="#2a1033" /><circle cx="48" cy="46" r="8" fill="#2a1033" />
    <circle cx="17" cy="46" r="3" fill="#fff" /><circle cx="48" cy="46" r="3" fill="#fff" />
    <path d="M12 38h24l8-18h6l-3-5h-8" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="6" y="16" width="20" height="17" rx="4" fill="#ffc21f" />
  </svg>
);

const Chilli = () => (
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path d="M3 5C9 5 16 9 18 17C9 17 3 12 3 5Z" fill="currentColor" />
    <path d="M3 5L1.5 2" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
  </svg>
);
/** One chilli for each step of the dataset's spice level. */
export const Heat = ({ level }: { level: number }) => (
  <span className="heat" role="img" aria-label={level === 0 ? "Not spicy" : `Spice ${level} of 5`}>
    {level === 0 ? "mild" : Array.from({ length: level }, (_, i) => <Chilli key={i} />)}
  </span>
);
