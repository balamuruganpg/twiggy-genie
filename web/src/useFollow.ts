import { useCallback, useRef, useState } from "react";

const NEAR = 24; // pixels from the bottom that still count as "at the bottom"
const calm = matchMedia("(prefers-reduced-motion: reduce)");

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
    const left = el.scrollHeight - el.clientHeight - el.scrollTop;
    if (left < 1) return;
    el.scrollTop += calm.matches ? left : Math.max(1, left * 0.2);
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
    if (box.current && following.current) box.current.scrollTop = box.current.scrollHeight;
  }, []);

  const onScroll = useCallback(() => {
    const el = box.current;
    if (!el) return; // the last scroll event can arrive just after the page was hidden
    const near = el.scrollHeight - el.clientHeight - el.scrollTop < NEAR;
    // We only ever move down, so moving up is the reader.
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
