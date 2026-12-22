import { useEffect, useState, type FormEvent } from "react";
import { api, errorText, money, type Account, type Cart, type Dish, type Menu, type Search } from "./api.js";
import { DishMark } from "./DishMark.js";

export function Browse({ account, cart, setQuantity }: {
  account: Account;
  cart: Cart | null;
  setQuantity(dishId: string, quantity: number): Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [veg, setVeg] = useState(false);
  const [found, setFound] = useState<Search | null>(null);
  const [problem, setProblem] = useState("");

  async function search() {
    const filters = new URLSearchParams();
    if (query.trim()) filters.set("query", query.trim());
    if (maxPrice) filters.set("max_price", maxPrice);
    if (veg) filters.set("veg", "true");
    setProblem("");
    await api<Search>("GET", `/restaurants?${filters}`).then(setFound, (e: unknown) => setProblem(errorText(e)));
  }
  useEffect(() => void search(), [account]); // again when the profile changes

  return (
    <section className="page">
      <h1>Browse {account.city}</h1>
      <form className="filters" onSubmit={(event: FormEvent) => { event.preventDefault(); void search(); }}>
        <input aria-label="Dish or restaurant" placeholder="Dish or restaurant" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} />
        <input aria-label="Highest price in rupees" type="number" min={0} placeholder="Up to ₹" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
        <label><input type="checkbox" checked={veg} onChange={(e) => setVeg(e.target.checked)} /> Veg only</label>
        <button className="primary">Search</button>
      </form>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!found && !problem && <p className="quiet">Loading restaurants…</p>}
      {found?.restaurants.length === 0 && (
        <p>
          Nothing matches.{" "}
          {found.similar_names.length > 0 && `Similar names: ${found.similar_names.map((r) => r.name).join(", ")}. `}
          {found.available_in_cities.length > 0 && `Available in ${found.available_in_cities.join(", ")}. `}
          Try fewer filters.
        </p>
      )}
      {found?.restaurants.map((r) => <Restaurant key={r.id} found={r} cart={cart} setQuantity={setQuantity} />)}
    </section>
  );
}

function Restaurant({ found, cart, setQuantity }: {
  found: Menu;
  cart: Cart | null;
  setQuantity(dishId: string, quantity: number): Promise<void>;
}) {
  const [full, setFull] = useState<Menu | null>(null);
  const [problem, setProblem] = useState("");
  const shown = full ?? found;
  const attempt = (work: Promise<unknown>) => {
    setProblem("");
    work.catch((error: unknown) => setProblem(errorText(error)));
  };
  return (
    <article className={shown.is_open ? "restaurant" : "restaurant closed"}>
      <h2>{shown.name}</h2>
      <p className="quiet">
        {shown.cuisine}, rated {shown.rating}. {shown.is_open ? `${shown.travel_minutes} min away.` : "Closed now."}
      </p>
      <ul>
        {shown.dishes.map((dish) => (
          <DishRow key={dish.id} dish={dish} quantity={cart?.items.find((i) => i.dish_id === dish.id)?.quantity ?? 0}
            onSet={(quantity) => attempt(setQuantity(dish.id, quantity))} />
        ))}
      </ul>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!full && (
        <button onClick={() => attempt(api<Menu>("GET", `/restaurants/${found.id}/menu`).then(setFull))}>Full menu</button>
      )}
    </article>
  );
}

function DishRow({ dish, quantity, onSet }: { dish: Dish; quantity: number; onSet(quantity: number): void }) {
  return (
    <li className={dish.can_add ? "dish" : "dish blocked"}>
      <DishMark type={dish.veg_type} />
      <div>
        <strong>{dish.name}</strong>
        <span className="quiet">{money(dish.price)}, {dish.eta_minutes} min, spice {dish.spice_level} of 5</span>
        {dish.reasons.map((reason) => <span key={reason} className="reason">{reason}</span>)}
      </div>
      {dish.can_add && (
        <button aria-label={`Add ${dish.name}`} onClick={() => onSet(quantity + 1)}>
          {quantity > 0 ? `Add (${quantity})` : "Add"}
        </button>
      )}
    </li>
  );
}
