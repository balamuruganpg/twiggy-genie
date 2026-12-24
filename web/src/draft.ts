/**
 * The reply that is being written. It lives outside React's state, so a new word redraws
 * only the one element that shows it, and never the messages above. Words arrive in
 * bursts; showing a share of the backlog in each frame makes them flow.
 */
export function createDraft() {
  let received = "";
  let shown = "";
  let frame = 0;
  const readers = new Set<() => void>();
  const tell = () => readers.forEach((read) => read());

  function step() {
    frame = 0;
    const left = received.length - shown.length;
    if (left === 0) return;
    let end = shown.length + Math.ceil(left / 6);
    if (/[\uD800-\uDBFF]/.test(received[end - 1]!)) end++; // never half an emoji
    shown = received.slice(0, end);
    tell();
    frame = requestAnimationFrame(step);
  }

  return {
    subscribe(read: () => void) {
      readers.add(read);
      return () => void readers.delete(read);
    },
    text: () => shown,
    isShown: () => shown !== "",
    add(piece: string) {
      received += piece;
      frame ||= requestAnimationFrame(step);
    },
    clear() {
      cancelAnimationFrame(frame);
      frame = 0;
      received = shown = "";
      tell();
    },
  };
}

export type Draft = ReturnType<typeof createDraft>;
