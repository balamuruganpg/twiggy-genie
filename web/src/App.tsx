import { useCallback, useEffect, useState } from "react";
import { api, ApiError, errorText, type Account, type Cart } from "./api.js";
import { Account as AccountPage } from "./Account.js";
import { Browse } from "./Browse.js";
import { CartPanel } from "./CartPanel.js";
import { Chat } from "./Chat.js";
import { Orders } from "./Orders.js";
import { useGenie } from "./useGenie.js";
import { Welcome } from "./Welcome.js";

const TABS = ["Genie", "Browse", "Orders", "Profile"] as const;
type Tab = (typeof TABS)[number];

export function App() {
  const [account, setAccount] = useState<Account | null | undefined>(undefined);
  const [problem, setProblem] = useState("");
  const load = useCallback(async () => {
    setProblem("");
    try {
      setAccount(await api<Account>("GET", "/me"));
    } catch (error) {
      if (error instanceof ApiError && error.code === "UNAUTHENTICATED") setAccount(null);
      else setProblem(errorText(error));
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
  if (account === undefined) return <main className="center" aria-busy="true">Loading…</main>;
  if (account === null) return <Welcome onDone={load} />;
  return <Shop account={account} onAccount={setAccount} onLogout={() => setAccount(null)} />;
}

function Shop({ account, onAccount, onLogout }: {
  account: Account;
  onAccount(account: Account): void;
  onLogout(): void;
}) {
  const [tab, setTab] = useState<Tab>("Genie");
  const [cart, setCart] = useState<Cart | null>(null);
  const [cartOpen, setCartOpen] = useState(false); // only matters on small screens
  const genie = useGenie(setCart);

  const loadCart = useCallback(async () => {
    setCart(await api<Cart>("GET", "/cart").catch(() => null));
  }, []);
  useEffect(() => void loadCart(), [loadCart]);

  /** Throws the server's reason if the dish is not allowed. */
  async function setQuantity(dish_id: string, quantity: number) {
    setCart(await api<Cart>("POST", "/cart/items", { dish_id, quantity, mode: "set" }));
    genie.cartChanged();
  }
  function review() {
    setCartOpen(false);
    setTab("Genie");
    void genie.preview();
  }

  const count = cart?.items.reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  return (
    <div className="shop">
      <header>
        <span className="logo"><img src="/leaf.svg" alt="" /> Twiggy</span>
        <nav aria-label="Main">
          {TABS.map((name) => (
            <button key={name} aria-current={tab === name ? "page" : undefined} onClick={() => setTab(name)}>
              {name}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {tab === "Genie" && <Chat genie={genie} account={account} />}
        {tab === "Browse" && <Browse account={account} cart={cart} setQuantity={setQuantity} />}
        {tab === "Orders" && <Orders />}
        {tab === "Profile" && (
          <AccountPage
            account={account}
            onChange={(changed) => {
              onAccount(changed);
              genie.cartChanged();
              void loadCart();
            }}
            onLogout={onLogout}
          />
        )}
      </main>
      <button className="cart-bar" aria-expanded={cartOpen} onClick={() => setCartOpen(!cartOpen)}>
        <span>{count === 0 ? "Cart is empty" : `${count} ${count === 1 ? "item" : "items"} in cart`}</span>
        <span>{cartOpen ? "Close" : "View cart"}</span>
      </button>
      <CartPanel cart={cart} busy={genie.busy} open={cartOpen} setQuantity={setQuantity} onReview={review} />
    </div>
  );
}
