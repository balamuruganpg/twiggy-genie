import { Activity, useCallback, useEffect, useState } from "react";
import { api, ApiError, errorText, type Account } from "./api.js";
import { Account as AccountPage } from "./Account.js";
import { Browse } from "./Browse.js";
import { CartPanel } from "./CartPanel.js";
import type { NewDish } from "./cart-view.js";
import { Chat } from "./Chat.js";
import { Orders } from "./Orders.js";
import { Placeholder } from "./Placeholder.js";
import { useCart } from "./useCart.js";
import { useGenie } from "./useGenie.js";
import { useOrders } from "./useOrders.js";
import { Welcome } from "./Welcome.js";

const TABS = ["Genie", "Browse", "Orders", "Profile"] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [isNew, setIsNew] = useState(false); // came through the welcome page just now
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    setProblem("");
    try {
      setAccount(await api<Account>("GET", "/me"));
    } catch (error) {
      if (error instanceof ApiError && error.code === "UNAUTHENTICATED") {
        setIsNew(true);
        setAccount(null);
      } else setProblem(errorText(error));
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (problem) {
    return (
      <main className="center">
        <p>{problem}</p>
        <button className="primary" onClick={() => void load()}>Try again</button>
      </main>
    );
  }
  if (account === undefined) {
    // The same as in index.html, so nothing moves when the script takes over.
    return (
      <div className="boot">
        <header><span className="logo"><img src="/leaf.svg" alt="" /> Twiggy</span></header>
        <Placeholder label="Loading Twiggy" cards={2} />
      </div>
    );
  }
  if (account === null) return <Welcome onDone={load} />;
  return (
    <Shop
      account={account}
      isNew={isNew}
      onAccount={setAccount}
      onLogout={() => {
        setIsNew(true);
        setAccount(null);
      }}
    />
  );
}

function Shop({ account, isNew, onAccount, onLogout }: {
  account: Account;
  isNew: boolean;
  onAccount(account: Account): void;
  onLogout(): void;
}) {
  const [tab, setTab] = useState<Tab>("Genie");
  const [cartOpen, setCartOpen] = useState(false); // only matters on small screens
  const orders = useOrders();
  const { cart, changes, problem, change, show, load, settled } = useCart();
  const genie = useGenie({ isNew, onCart: show, cartSaved: settled, loadOrders: orders.load });
  const { cartChanged, preview } = genie.actions;

  const setQuantity = useCallback((dishId: string, by: 1 | -1, dish?: NewDish) => {
    void change(dishId, by, dish).then((accepted) => accepted && cartChanged());
  }, [change, cartChanged]);
  function review() {
    setCartOpen(false);
    setTab("Genie");
    void preview();
  }

  const count = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  const mode = (name: Tab) => (tab === name ? "visible" : "hidden");
  return (
    <div className="shop">
      <header>
        <span className="logo"><img src="/leaf.svg" alt="" /> Twiggy</span>
        <nav aria-label="Main">
          {TABS.map((name) => (
            <button
              key={name}
              aria-current={tab === name ? "page" : undefined}
              onClick={() => { setTab(name); setCartOpen(false); }}
            >
              {name}
            </button>
          ))}
        </nav>
      </header>
      {/* Hidden pages keep their content and scroll position, so going back is instant. */}
      <main>
        <Activity mode={mode("Genie")}><Chat genie={genie} name={account.name} orders={orders.orders} /></Activity>
        <Activity mode={mode("Browse")}>
          <Browse account={account} cart={cart} changes={changes} problem={problem} setQuantity={setQuantity} />
        </Activity>
        <Activity mode={mode("Orders")}><Orders {...orders} /></Activity>
        {tab === "Profile" && (
          <AccountPage
            account={account}
            onChange={(changed) => {
              onAccount(changed);
              cartChanged();
              void load();
            }}
            onLogout={onLogout}
          />
        )}
      </main>
      <button className="cart-bar" aria-expanded={cartOpen} onClick={() => setCartOpen(!cartOpen)}>
        <span key={count} className="changed">
          {count === 0 ? "Cart is empty" : `${count} ${count === 1 ? "item" : "items"} in cart`}
        </span>
        <span>{cartOpen ? "Close" : "View cart"}</span>
      </button>
      <CartPanel cart={cart} busy={genie.busy} open={cartOpen} setQuantity={setQuantity} onReview={review}
        // Browse shows the reason itself when the dish is not in the cart.
        problem={problem && (!problem.dishId || cart?.items.some((i) => i.dish_id === problem.dishId)) ? problem.text : undefined}
      />
    </div>
  );
}
