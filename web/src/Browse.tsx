import { memo, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, errorText, type Account, type Menu, type Search } from "./api.js";
import { dishesOf } from "./chat-view.js";
import { Cards, type Table } from "./Dishes.js";
import { Placeholder } from "./Placeholder.js";
import { inRupees } from "./rupees.js";

/** Every restaurant in the city with its dishes, on the same cards that Genie shows. */
export const Browse = memo(function Browse({ account, table }: { account: Account; table: Table }) {
  const [query, setQuery] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [veg, setVeg] = useState(false);
  const [found, setFound] = useState<{ answer: Search; isFiltered: boolean } | null>(null);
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
      const news = { answer, isFiltered: filters.size > 0 };
      // A slow older answer must not replace a newer one, and the same answer again redraws nothing.
      if (mine === newest.current) setFound((old) => (JSON.stringify(old) === JSON.stringify(news) ? old : news));
    } catch (error) {
      if (mine === newest.current) setProblem(errorText(error));
    }
    if (mine === newest.current) setSearching(false);
  }
  // Also each time the page is opened again: the old results stay on screen meanwhile.
  useEffect(() => void search(), [account, veg]);
  const restaurants = found?.answer.restaurants;

  return (
    <section className="view"><div className="page">
      <h1>Browse {account.city}</h1>
      <form className="filters" role="search" onSubmit={(event: FormEvent) => { event.preventDefault(); setSearching(true); void search(); }}>
        <input aria-label="Dish or restaurant" placeholder="Dish or restaurant" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} />
        <button className="go">Search</button>
        <label className="limit">Up to ₹<input type="number" min={0} inputMode="numeric" aria-label="Highest price in rupees" placeholder="any" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} /></label>
        <div className="choices">
          <label><input type="checkbox" checked={veg} onChange={(e) => { setSearching(true); setVeg(e.target.checked); }} /><span>Veg only</span></label>
        </div>
      </form>
      {problem && <p className="notice problem" role="alert">{problem}</p>}
      {!found && !problem && <Placeholder label="Loading restaurants" cards={3} lines={5} />}
      <div className={searching ? "results stale" : "results"} aria-busy={searching}>
        {restaurants?.length === 0 && <p className="notice" role="status">{inRupees(found?.answer.hint ?? "")}</p>}
        {restaurants?.map((r, i) => <Restaurant key={r.id} account={account} found={r} isFiltered={found!.isFiltered} still={i > 1} table={table} />)}
      </div>
    </div></section>
  );
});

function Restaurant({ account, found, isFiltered, still, table }: { account: Account; found: Menu; isFiltered: boolean; still: boolean; table: Table }) {
  const [opened, setOpened] = useState<{ menu: Menu; account: Account } | null>(null);
  const full = opened?.account === account ? opened.menu : null; // a menu checked against an older profile is not used
  const [loading, setLoading] = useState(false);
  const [problem, setProblem] = useState("");
  const { is_open, name, cuisine, rating, travel_minutes } = found;
  // The whole restaurant is closed, so its cards need not repeat it.
  const dishes = useMemo(() => dishesOf(full ?? found).map((dish) => (is_open ? dish : { ...dish, reasons: [] })), [full, found, is_open]);
  async function openMenu() {
    setLoading(true);
    setProblem("");
    await api<Menu>("GET", `/restaurants/${found.id}/menu`).then((menu) => setOpened({ menu, account }), (e: unknown) => setProblem(errorText(e)));
    setLoading(false);
  }
  return (
    <section className="restaurant" aria-label={name}>
      <div className="board">
        <h2>{name}</h2>
        <p className="facts"><span>{cuisine}</span><span>{rating} rated</span><span>{is_open ? `${travel_minutes} min away` : "Closed now"}</span></p>
      </div>
      <div className="found"><Cards dishes={dishes} all={full !== null || isFiltered} still={still} table={table} /></div>
      {problem && <p className="notice problem" role="alert">{problem}</p>}
      {!full && <button className="menu" disabled={loading} aria-label={`Full menu of ${name}`} onClick={() => void openMenu()}>{loading ? "Loading the menu" : "Full menu"}</button>}
    </section>
  );
}
