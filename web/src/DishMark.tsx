/** The mark printed on food in India: a green dot is veg, a brown triangle is not. */
export function DishMark({ type }: { type: string }) {
  const label = type === "veg" ? "Vegetarian" : type === "egg" ? "Contains egg" : "Non-vegetarian";
  return (
    <svg className={`mark ${type}`} viewBox="0 0 16 16" role="img" aria-label={label}>
      <rect x="1" y="1" width="14" height="14" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" />
      {type === "nonveg" ? <path d="M8 4l4.2 7.5H3.8z" fill="currentColor" /> : <circle cx="8" cy="8" r="3.6" fill="currentColor" />}
    </svg>
  );
}
