import { memo, useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, type Account, type Cart, type Dish, type Menu, type Search } from "./api.js";
import type { Change, NewDish } from "./cart-view.js";
import { DishMark } from "./DishMark.js";
import { Placeholder } from "./Placeholder.js";
import { inRupees, money } from "./rupees.js";

interface CartProps {
  cart: Cart | null;
  changes: ReadonlyMap<string, Change>; // tapped, but not confirmed by the server yet
  problem: { dishId: string | null; text: string } | null;
  setQuantity(dishId: string, by: 1 | -1, dish?: NewDish): void;
}

export const Browse = memo(function Browse({ account, ...cartProps }: { account: Account } & CartProps) {
  const [query, setQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [veg, setVeg] = useState(false);
  const [found, setFound] = useState<Search | null>(null);
  const [problem, setProblem] = useState("");
  const [searching, setSearching] = useState(false);
  const newest = useRef(0);

  async function search() {
    const mine = ++newest.current;
    const filters = new URLSearchParams();
    if (query.trim()) filters.set("query", query.trim());
    if (maxPrice) filters.set("max_price", maxPrice);
    if (veg) filters.set("veg", "true");
    setProblem("");
    try {
      const answer = await api<Search>("GET", `/restaurants?${filters}`);
      if (mine === newest.current) setFound(answer); // a slow older answer must not replace a newer one
    } catch (error) {
      if (mine === newest.current) setProblem(errorText(error));
    }
    if (mine === newest.current) setSearching(false);
  }
  // Also each time the page is opened again: the old results stay on screen meanwhile.
  useEffect(() => void search(), [account]);

  return (
    <section className="view"><div className="page">
      <h1>Browse {account.city}</h1>
      <form className="filters" onSubmit={(event: FormEvent) => { event.preventDefault(); setSearching(true); void search(); }}>
        <input aria-label="Dish or restaurant" placeholder="Dish or restaurant" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} />
        <input aria-label="Highest price in rupees" type="number" min={0} placeholder="Up to ₹" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
        <label><input type="checkbox" checked={veg} onChange={(e) => setVeg(e.target.checked)} /> Veg only</label>
        <button className="primary">{searching ? "Searching…" : "Search"}</button>
      </form>
      {problem && <p className="problem" role="alert">{problem}</p>}
      {!found && !problem && <Placeholder label="Loading restaurants" cards={3} lines={5} />}
      <div className={searching ? "results stale" : "results"}>
        {found?.restaurants.length === 0 && <p>{inRupees(found.hint ?? "")}</p>}
        {found?.restaurants.map((r) => <Restaurant key={r.id} found={r} {...cartProps} />)}
      </div>
    </div></section>
  );
});

function Restaurant({ found, cart, changes, problem, setQuantity }: { found: Menu } & CartProps) {
  const [full, setFull] = useState<Menu | null>(null);
  const [loading, setLoading] = useState(false);
  const [menuProblem, setMenuProblem] = useState("");
  const shown = full ?? found;
  async function openMenu() {
    setLoading(true);
    setMenuProblem("");
    await api<Menu>("GET", `/restaurants/${found.id}/menu`).then(setFull, (e: unknown) => setMenuProblem(errorText(e)));
    setLoading(false);
  }
  const refused = shown.dishes.some((dish) => dish.id === problem?.dishId) ? problem?.text : "";
  return (
    <article className={shown.is_open ? "restaurant enter" : "restaurant closed enter"}>
      <h2>{shown.name}</h2>
      <p className="quiet">
        {shown.cuisine}, rated {shown.rating}. {shown.is_open ? `${shown.travel_minutes} min away.` : "Closed now."}
      </p>
      <ul>
        {shown.dishes.map((dish) => (
          <DishRow
            key={dish.id} dish={dish} restaurant={found} setQuantity={setQuantity}
            quantity={cart?.items.find((item) => item.dish_id === dish.id)?.quantity ?? 0}
            isWaiting={changes.has(dish.id)}
          />
        ))}
      </ul>
      {(refused || menuProblem) && <p className="problem" role="alert">{refused || menuProblem}</p>}
      {!full && <button disabled={loading} onClick={() => void openMenu()}>{loading ? "Loading the menu…" : "Full menu"}</button>}
    </article>
  );
}

/** `memo`: adding one dish does not redraw all the others. */
const DishRow = memo(function DishRow({ dish, restaurant, quantity, isWaiting, setQuantity }: {
  dish: Dish;
  restaurant: Menu;
  quantity: number;
  isWaiting: boolean;
  setQuantity: CartProps["setQuantity"];
}) {
  const label = quantity > 0 ? `Add (${quantity})` : isWaiting ? "Adding…" : "Add";
  return (
    <li className={dish.can_add ? "dish" : "dish blocked"}>
      <DishMark type={dish.veg_type} />
      <div>
        <strong>{dish.name}</strong>
        <span className="quiet">{money(dish.price)}, {dish.eta_minutes} min, spice {dish.spice_level} of 5</span>
        {dish.reasons.map((reason) => <span key={reason} className="reason">{reason}</span>)}
      </div>
      {dish.can_add && (
        <button
          aria-label={`Add ${dish.name}`}
          onClick={() => setQuantity(dish.id, 1, { id: dish.id, name: dish.name, price: dish.price, restaurant })}
        >
          <span key={label} className="changed">{label}</span>
        </button>
      )}
    </li>
  );
});
