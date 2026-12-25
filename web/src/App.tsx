import { motion, MotionConfig } from "motion/react";
import { Activity, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, errorText, type Account } from "./api.js";
import { Account as AccountPage } from "./Account.js";
import { Leaf } from "./art.js";
import { Browse } from "./Browse.js";
import type { NewDish } from "./cart-view.js";
import { Chat, Composer } from "./Chat.js";
import { dishPicture } from "./dish-picture.js";
import type { Table } from "./Dishes.js";
import { McpLink } from "./McpCard.js";
import { fly, soft } from "./moves.js";
import { Orders } from "./Orders.js";
import { Placeholder } from "./Placeholder.js";
import { IDEAS, Thali, type Scene } from "./Thali.js";
import { isActive } from "./track.js";
import { useCart } from "./useCart.js";
import { useGenie } from "./useGenie.js";
import { useOrders } from "./useOrders.js";
import { Welcome } from "./Welcome.js";

const TABS = ["Genie", "Orders", "Profile", "Browse"] as const;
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
        <button className="go" onClick={() => void load()}>Try again</button>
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
  return (
    // For people who asked their device for less motion, only the fades stay.
    <MotionConfig reducedMotion="user">
      {account === null ? <Welcome onDone={load} /> : (
        <Shop
          account={account}
          isNew={isNew}
          onAccount={setAccount}
          onLogout={() => {
            setIsNew(true);
            setAccount(null);
          }}
        />
      )}
    </MotionConfig>
  );
}

function Shop({ account, isNew, onAccount, onLogout }: {
  account: Account;
  isNew: boolean;
  onAccount(account: Account): void;
  onLogout(): void;
}) {
  const [tab, setTab] = useState<Tab>("Genie");
  const plate = useRef<HTMLDivElement>(null);
  const orders = useOrders();
  const { cart, problem, change, show, load, settled, empty, dismiss } = useCart();
  const genie = useGenie({ isNew, onCart: show, onOrder: orders.put, cartSaved: settled, loadOrders: orders.load });
  const { cartChanged, preview, say, reset } = genie.actions;
  useEffect(() => {
    for (const { dish } of IDEAS) new Image().src = dishPicture(dish);
  }, []);

  function open(name: Tab) {
    setTab(name);
    dismiss();
  }
  const setQuantity = useCallback((dishId: string, by: 1 | -1, dish?: NewDish) => {
    void change(dishId, by, dish).then((accepted) => accepted && cartChanged());
  }, [change, cartChanged]);
  const kitchen = useRef<string | undefined>(undefined); // whose food is on the thali
  useEffect(() => void (kitchen.current = cart?.restaurant?.id), [cart]);
  const add = useCallback<Table["add"]>(({ id, name, price, restaurant }, picture) => {
    // The server refuses a dish from a second restaurant, so do not throw it.
    const fits = !kitchen.current || kitchen.current === restaurant.id;
    if (fits && picture && plate.current) fly(id, picture, plate.current);
    setQuantity(id, 1, { id, name, price, restaurant });
  }, [setQuantity]);
  const less = useCallback((dishId: string) => setQuantity(dishId, -1), [setQuantity]);
  const table = useMemo<Table>(() => ({ cart, busy: genie.busy, add, less }), [cart, genie.busy, add, less]);

  // The order on the plate: one that is on its way, or the one that just arrived.
  const [followed, setFollowed] = useState<string | null>(null);
  const moving = orders.orders?.find(isActive);
  if (moving && moving.order_id !== followed) setFollowed(moving.order_id);
  const order = moving ?? orders.orders?.find((o) => o.order_id === followed && o.status === "DELIVERED");
  const isFilled = (cart?.items.length ?? 0) > 0;
  const isStart = tab === "Genie" && genie.loaded && genie.rows.length === 0 && !genie.busy;
  // The whole order is the last thing in the chat, so the thali need not repeat it.
  const isReviewing = tab === "Genie" && genie.pending?.type === "order" && ["preview", "approval"].includes(genie.rows.at(-1)?.item.type ?? "");
  const scene: Scene = isFilled ? "cart" : order ? "order" : isStart && cart ? "ideas" : "cart";

  return (
    <div className={`shop on-${tab.toLowerCase()} ${scene}${isFilled ? " filled" : ""}${isStart ? " start" : ""}`}>
      <Leaf />
      <header>
        <span className="logo"><img src="/leaf.svg" alt="" /> Twiggy</span>
        <McpLink account={account} />
        <nav aria-label="Main">
          {TABS.map((name) => (
            <button key={name} aria-current={tab === name ? "page" : undefined} onClick={() => open(name)}>
              {tab === name && <motion.i layoutId="tab" transition={soft} />}
              <span>{name}</span>
            </button>
          ))}
        </nav>
      </header>
      {/* Hidden pages keep their content and scroll position, so going back is instant. */}
      <main>
        <Chat genie={genie} name={account.name} isShown={tab === "Genie"} ideasOnPlate={scene === "ideas"} orders={orders} table={table} />
        <Activity mode={tab === "Orders" ? "visible" : "hidden"}><Orders {...orders} /></Activity>
        <Activity mode={tab === "Profile" ? "visible" : "hidden"}>
          <AccountPage
            account={account}
            onChange={(changed) => {
              onAccount(changed);
              cartChanged();
              void load();
            }}
            onLogout={onLogout}
          />
        </Activity>
        <Activity mode={tab === "Browse" ? "visible" : "hidden"}>
          <Browse account={account} table={table} />
        </Activity>
      </main>
      <Thali
        scene={scene} isReviewing={isReviewing} cart={cart} order={order} ahead={orders.ahead} busy={genie.busy} problem={problem} plate={plate}
        onAsk={say} setQuantity={setQuantity} onClear={() => setFollowed(null)}
        onEmpty={() => void empty().then((accepted) => accepted && cartChanged())}
        onReview={() => { open("Genie"); void preview(); }}
      />
      <Composer busy={genie.busy} hidden={tab !== "Genie"} canReset={genie.rows.length > 0} onSend={(text) => void say(text)} onReset={reset} />
    </div>
  );
}
