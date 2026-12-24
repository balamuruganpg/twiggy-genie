import { memo, useEffect, useLayoutEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { clock, type Item, type Order, type PendingView } from "./api.js";
import type { Draft } from "./draft.js";
import { Placeholder } from "./Placeholder.js";
import { inRupees, money } from "./rupees.js";
import { useFollow } from "./useFollow.js";
import type { Genie } from "./useGenie.js";

const IDEAS = [
  "Spicy veg biryani under ₹300",
  "Light Jain lunch",
  "Dessert that arrives in 30 minutes",
  "Mujhe kuch teekha khana hai",
];

/** The page shows plain text, so bold markers from the AI are removed. */
const plain = (text: string) => text.replaceAll("**", "");

/** Only the question the server is waiting on has working buttons. */
function isActive(item: Item, isLast: boolean, pending: PendingView): boolean {
  switch (item.type) {
    case "question":
      return isLast;
    case "cancel":
      return isLast && pending?.type === "cancel";
    case "preview":
      return pending?.type === "order" && !pending.approve_amount && pending.confirmation_id === item.preview.confirmation_id;
    case "approval":
      return pending?.type === "order" && pending.approve_amount && pending.confirmation_id === item.confirmation_id;
    default:
      return false;
  }
}

export function Chat({ genie, name, orders }: { genie: Genie; name: string | null; orders: Order[] | null }) {
  const { rows, pending, busy, status, loaded, draft, actions } = genie;
  const { away, follow, jump, letGo, bind } = useFollow();
  // Runs each time the chat is opened, also when coming back from another page.
  useLayoutEffect(() => {
    actions.settle();
    jump();
  }, [actions, jump, loaded]);
  useEffect(() => follow(), [follow, rows]);
  // A turn starts with something the person did, so show its result even if they had scrolled up.
  useEffect(() => {
    if (busy) follow(true);
  }, [follow, busy]);
  const send = actions.say;

  return (
    <section className="chat view">
      <div
        className="log" role="log" aria-label="Chat with Genie" {...bind}
        onClick={(event) => { if ((event.target as Element).closest("summary")) letGo(); }} // reading details
      >
        {!loaded && <Placeholder label="Loading your chat" cards={2} />}
        {loaded && rows.length === 0 && (
          <div className="start">
            <h1>What do you feel like{name ? `, ${name}` : ""}?</h1>
            <p>Name a dish, a mood or a price. I only suggest food that fits your profile.</p>
            <div className="options">
              {IDEAS.map((idea) => <button key={idea} disabled={busy} onClick={() => void send(idea)}>{idea}</button>)}
            </div>
          </div>
        )}
        {rows.map(({ key, item, still }, index) => {
          const active = isActive(item, index === rows.length - 1, pending);
          return (
            <ChatItem
              key={key} item={item} still={still} active={active} busy={active && busy} actions={actions}
              cancelledAt={item.type === "order" ? orders?.find((o) => o.order_id === item.order.order_id)?.cancelled_at : null}
            />
          );
        })}
        <Writing draft={draft} onGrow={follow} />
        {busy && <Thinking draft={draft} status={status} />}
      </div>
      {away && <button className="latest" onClick={() => follow(true)}>Latest messages</button>}
      <Composer busy={busy} canReset={rows.length > 0} onSend={(text) => void send(text)} onReset={actions.reset} />
    </section>
  );
}

/** The reply while it is being written. The only part that redraws for each new word. */
function Writing({ draft, onGrow }: { draft: Draft; onGrow(): void }) {
  const text = useSyncExternalStore(draft.subscribe, draft.text);
  useLayoutEffect(() => {
    if (text) onGrow();
  }, [text, onGrow]);
  return text && <div className="row"><p className="bubble assistant">{plain(inRupees(text))}</p></div>;
}

function Thinking({ draft, status }: { draft: Draft; status: string }) {
  const isWriting = useSyncExternalStore(draft.subscribe, draft.isShown);
  if (isWriting) return null;
  return <div className="row enter"><p className="bubble assistant typing" role="status"><i /><i /><i /> {status || "Working"}</p></div>;
}

/** Has its own state, so typing does not redraw the chat. */
function Composer({ busy, canReset, onSend, onReset }: {
  busy: boolean;
  canReset: boolean;
  onSend(text: string): void;
  onReset(): void;
}) {
  const [text, setText] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !text.trim()) return;
    onSend(text.trim());
    setText("");
  }
  return (
    <form className="composer" onSubmit={submit}>
      <input
        aria-label="Message to Genie"
        placeholder="Tell Genie what you want"
        value={text}
        maxLength={1000}
        onChange={(event) => setText(event.target.value)}
      />
      <button className="primary" disabled={busy || !text.trim()}>Send</button>
      {canReset && <button type="button" disabled={busy} onClick={onReset}>New chat</button>}
    </form>
  );
}

let freeFrom = 0;
/** Lines that arrive together appear one by one, 80 ms apart. Returns the wait in ms. */
function nextTurn(): number {
  const now = performance.now();
  const start = Math.min(Math.max(now, freeFrom), now + 320);
  freeFrom = start + 80;
  return Math.round(start - now);
}

interface ItemProps {
  item: Item;
  still: boolean;
  active: boolean; // its buttons work
  busy: boolean;
  cancelledAt: string | null | undefined;
  actions: Genie["actions"];
}

/** `memo`: a message that did not change is not drawn again. */
const ChatItem = memo(function ChatItem(props: ItemProps) {
  const [wait] = useState(() => (props.still ? 0 : nextTurn()));
  return (
    <div className={props.still ? "row" : "row enter"} style={{ animationDelay: `${wait}ms` }}>
      <Content {...props} />
    </div>
  );
});

function Content({ item, active, busy, cancelledAt, actions }: ItemProps) {
  switch (item.type) {
    case "user":
      return <p className="bubble user">{item.text}</p>;
    case "assistant":
      return <p className="bubble assistant">{plain(item.text)}</p>;
    case "tool":
      return <ToolStep item={item} />;
    case "question":
      return (
        <div className="bubble assistant">
          <p>{item.question}</p>
          {active && item.options.length > 0 && (
            <div className="options">
              {item.options.map((option) => (
                <button key={option} disabled={busy} onClick={() => void actions.say(option)}>{option}</button>
              ))}
            </div>
          )}
        </div>
      );
    case "preview": {
      const { preview, question } = item;
      const address = preview.delivery_address;
      return (
        <div className="receipt">
          <h3>{preview.restaurant?.name}</h3>
          <ul>
            {preview.items.map((line) => (
              <li key={line.dish_id}><span>{line.quantity} × {line.name}</span><span>{money(line.line_total)}</span></li>
            ))}
            <li className="total"><span>Total</span><span>{money(preview.total)}</span></li>
          </ul>
          <p>
            To {address.address_line ?? `the centre of ${address.city}`}, in {preview.eta_is_approximate && "about "}
            {preview.eta_minutes} minutes.
          </p>
          {preview.warnings.map((warning) => <p key={warning} className="warning">{warning}</p>)}
          {active ? (
            <>
              <p>{question}</p>
              <button className="primary" disabled={busy} onClick={() => void actions.confirm(preview.confirmation_id, false)}>
                Yes, order for {money(preview.total)}
              </button>
              <p className="quiet">Valid until {clock(preview.expires_at)}</p>
            </>
          ) : <p className="quiet">This preview is closed.</p>}
        </div>
      );
    }
    case "approval":
      return (
        <div className="receipt approval">
          <p>{item.question}</p>
          {active && (
            <button className="primary" disabled={busy} onClick={() => void actions.confirm(item.confirmation_id, true)}>
              Yes, order at this amount
            </button>
          )}
        </div>
      );
    case "cancel":
      return (
        <div className="receipt approval">
          <p>{item.question}</p>
          {active && (
            <div className="options">
              <button className="primary" disabled={busy} onClick={() => void actions.say("yes")}>Yes, cancel it</button>
              <button disabled={busy} onClick={() => void actions.say("no")}>Keep the order</button>
            </div>
          )}
        </div>
      );
    case "order":
      return <Placed order={item.order} cancelledAt={cancelledAt} />;
    case "notice":
      return <p className={`notice ${item.reason}`} role="status">{item.text}</p>;
  }
}

/** One step Genie took. Its data can be long, so it is only built when somebody opens it. */
function ToolStep({ item }: { item: Extract<Item, { type: "tool" }> }) {
  const [open, setOpen] = useState(false);
  return (
    <details className={item.ok ? "tool" : "tool failed"} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{item.label}</summary>
      {open && (
        <>
          <p><code>{item.name}</code></p>
          <pre tabIndex={0}>{JSON.stringify({ input: item.input, result: item.result }, null, 2)}</pre>
        </>
      )}
    </details>
  );
}

function Placed({ order, cancelledAt }: { order: Order; cancelledAt: string | null | undefined }) {
  if (cancelledAt) {
    return (
      <div className="receipt cancelled">
        <h3>Cancelled</h3>
        <p>{order.restaurant.name}, {money(order.total)}. Cancelled at {clock(cancelledAt)}. It will not be delivered.</p>
      </div>
    );
  }
  return (
    <div className="receipt placed">
      <h3>Order placed</h3>
      <p>
        {order.restaurant.name}, {money(order.total)}. Expected at {clock(order.estimated_delivery_at)}.
      </p>
      <p className="quiet">Follow it, or cancel it before cooking starts, under Orders.</p>
    </div>
  );
}
