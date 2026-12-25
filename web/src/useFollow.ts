import { useCallback, useRef, useState } from "react";

const NEAR = 24; // pixels from the bottom that still count as "at the bottom"
const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** The bottom. But a placed order that is taller than the screen starts at its own top. */
function end(el: HTMLElement): number {
  let last = el.lastElementChild;
  if (last?.querySelector(".thinking")) last = last.previousElementSibling; // it goes away in a moment
  const bottom = el.scrollHeight - el.clientHeight;
  if (!(last instanceof HTMLElement) || !last.classList.contains("whole")) return bottom;
  return Math.min(bottom, last.offsetTop - el.offsetTop - NEAR);
}

/**
 * Keeps the newest message in view by gliding down, never by jumping. As soon as the
 * reader scrolls up it lets go, and it follows again when they return to the bottom.
 */
export function useFollow() {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const frame = useRef(0);
  const [away, setAway] = useState(false); // offers the way back down

  const glide = useCallback(() => {
    frame.current = 0;
    const el = box.current;
    if (!el || !following.current) return;
    const left = end(el) - el.scrollTop;
    if (Math.abs(left) < 1) return;
    // Upwards only for a placed order: the preview above it just closed and became shorter.
    el.scrollTop += calm.matches ? left : Math.sign(left) * Math.max(1, Math.abs(left) * 0.2);
    lastTop.current = el.scrollTop;
    frame.current = requestAnimationFrame(glide);
  }, []);

  /** Call after the content changed. `force`: also when the reader was further up. */
  const follow = useCallback((force = false) => {
    if (force) following.current = true;
    if (following.current) frame.current ||= requestAnimationFrame(glide);
    else setAway(true);
  }, [glide]);

  /** Straight to the end, without gliding: for opening a chat. */
  const jump = useCallback(() => {
    if (box.current && following.current) box.current.scrollTop = end(box.current);
  }, []);

  const onScroll = useCallback(() => {
    const el = box.current;
    if (!el) return; // the last scroll event can arrive just after the page was hidden
    const near = el.scrollHeight - el.clientHeight - el.scrollTop < NEAR;
    // Our own steps are in lastTop already, so any other way up is the reader.
    if (near) following.current = true;
    else if (el.scrollTop < lastTop.current - 1) following.current = false;
    lastTop.current = el.scrollTop;
    if (near) setAway(false);
  }, []);
  const letGo = useCallback(() => void (following.current = false), []);

  return {
    away, follow, jump, letGo,
    bind: {
      ref: box,
      onScroll,
      onWheel: useCallback((event: React.WheelEvent) => {
        if (event.deltaY < 0 && event.currentTarget.scrollTop > 0) letGo();
      }, [letGo]),
      onTouchMove: letGo, // a finger is on it: do not pull against it
      onTouchEnd: onScroll,
    },
  };
}
