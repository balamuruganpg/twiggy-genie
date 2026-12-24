/** Grey shapes where content is about to appear, so a page is never blank. */
export function Placeholder({ label, cards = 1, lines = 3 }: { label: string; cards?: number; lines?: number }) {
  return (
    <div className="placeholder" role="status" aria-label={label}>
      {Array.from({ length: cards }, (_, card) => (
        <div key={card}>{Array.from({ length: lines }, (_, line) => <i key={line} />)}</div>
      ))}
    </div>
  );
}
