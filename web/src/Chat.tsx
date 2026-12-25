import { motion, stagger } from "motion/react";
import { memo, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { clock, type Item, type Order, type PendingView } from "./api.js";
import { foundDishes, groupSteps, sumUp, toBlocks, type ToolRow } from "./chat-view.js";
import { dishPicture } from "./dish-picture.js";
import { Dishes, type Table } from "./Dishes.js";
import type { Draft } from "./draft.js";
import { soft, Tick } from "./moves.js";
import { Placeholder } from "./Placeholder.js";
import { inRupees, money } from "./rupees.js";
import { IDEAS } from "./Thali.js";
import { Lines, OrderCard } from "./Tracker.js";
import { useFollow } from "./useFollow.js";
import type { Genie } from "./useGenie.js";
import type { OrdersState } from "./useOrders.js";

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

interface Props {
  genie: Genie;
  name: string | null;
  isShown: boolean; // the Genie page is the open one
  ideasOnPlate: boolean;
  orders: OrdersState;
  table: Table;
}

export function Chat({ genie, name, isShown, ideasOnPlate, orders, table }: Props) {
  const { rows, pending, busy, status, loaded, draft, actions } = genie;
  const { away, follow, jump, letGo, bind } = useFollow();
  // Runs each time the chat is opened, also when coming back from another page.
  useLayoutEffect(() => {
    if (!isShown) return;
    actions.settle();
    jump();
  }, [actions, jump, loaded, isShown]);
  useEffect(() => follow(), [follow, rows]);
  // A turn starts with something the person did, so show its result even if they had scrolled up.
  useEffect(() => follow(busy), [follow, busy]);
  const blocks = useMemo(() => toBlocks(rows, busy), [rows, busy]);
  // Fetch the pictures while Genie is still writing about the dishes.
  const last = rows.at(-1)?.item;
  useEffect(() => {
    if (last?.type === "tool") for (const dish of foundDishes([last])) new Image().src = dishPicture(dish.name);
  }, [last]);

  return (
    <section className="chat view" hidden={!isShown}>
      <div
        className="log" role="log" aria-label="Chat with Genie" {...bind}
        onClick={(event) => { if ((event.target as Element).closest("summary")) letGo(); }} // reading details
      >
        {!loaded && <Placeholder label="Loading your chat" cards={2} />}
        {loaded && rows.length === 0 && !busy && <Hello name={name} ideasOnPlate={ideasOnPlate} onAsk={actions.say} />}
        {blocks.map((block) => {
          if (block.type === "steps") return <Steps key={block.key} rows={block.rows} isFolded={block.isFolded} />;
          if (block.type === "dishes") return <Dishes key={block.key} dishes={block.dishes} still={block.still} table={table} />;
          const { item, still } = block.row;
          if (item.type === "order") {
            const order = orders.orders?.find((o) => o.order_id === item.order.order_id) ?? item.order;
            return <Entering key={block.key} still={still} className="row whole"><OrderCard order={order} ahead={orders.ahead} still={still} onCancel={orders.cancel} /></Entering>;
          }
          const active = isActive(item, block.row === rows.at(-1), pending);
          return <ChatItem key={block.key} item={item} still={still} active={active} busy={active && busy} actions={actions} />;
        })}
        <Writing draft={draft} onGrow={follow} />
        {busy && <Thinking draft={draft} status={status} />}
      </div>
      {away && <button className="latest" onClick={() => follow(true)}>Latest messages</button>}
    </section>
  );
}

const rise = { hide: { opacity: 0, y: 36 }, show: { opacity: 1, y: 0, transition: soft } };

function Hello({ name, ideasOnPlate, onAsk }: { name: string | null; ideasOnPlate: boolean; onAsk(text: string): void }) {
  return (
    <motion.div className="hello" initial="hide" animate="show" variants={{ show: { transition: { delayChildren: stagger(0.12) } } }}>
      <motion.h1 variants={rise}>What’s going on your plate today{name ? `, ${name}` : ""}?</motion.h1>
      <motion.p variants={rise}>
        {ideasOnPlate ? "Tap a bowl, or tell Genie" : "Tell Genie"} a dish, a mood or a price. It only suggests food that fits your profile.
      </motion.p>
      {!ideasOnPlate && (
        <motion.div className="options" variants={rise}>
          {IDEAS.map(({ ask }) => <button key={ask} onClick={() => onAsk(ask)}>{ask}</button>)}
        </motion.div>
      )}
    </motion.div>
  );
}

/** The reply while it is being written. The only part that redraws for each new word. */
function Writing({ draft, onGrow }: { draft: Draft; onGrow(): void }) {
  const text = useSyncExternalStore(draft.subscribe, draft.text);
  useLayoutEffect(() => {
    if (text) onGrow();
  }, [text, onGrow]);
  return text && <Entering still={false}><p className="bubble assistant">{plain(inRupees(text))}</p></Entering>;
}

/** Spices tossed in a pan, for as long as the server is working. */
function Thinking({ draft, status }: { draft: Draft; status: string }) {
  const isWriting = useSyncExternalStore(draft.subscribe, draft.isShown);
  if (isWriting) return null;
  return (
    <Entering still={false}>
      <p className="thinking" role="status"><span className="pan" aria-hidden="true"><i /><i /><i /><b /></span>{status || "Working"}</p>
    </Entering>
  );
}

/** Has its own state, so typing does not redraw the chat. */
export function Composer({ busy, hidden, canReset, onSend, onReset }: {
  busy: boolean;
  hidden: boolean;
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
    <form className="composer" hidden={hidden} onSubmit={submit}>
      {canReset && <button type="button" className="new" disabled={busy} onClick={onReset}>New chat</button>}
      <input
        aria-label="Message to Genie" placeholder="Tell Genie what you want" value={text} maxLength={1000}
        enterKeyHint="send" onChange={(event) => setText(event.target.value)}
      />
      <button className="send" aria-label="Send" disabled={busy || !text.trim()}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V5M5 11l7-7 7 7" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
    </form>
  );
}

let freeFrom = 0;
/** Lines that arrive together appear one by one, 120 ms apart. Returns the wait in seconds. */
function nextTurn(): number {
  const now = performance.now();
  const start = Math.min(Math.max(now, freeFrom), now + 360);
  freeFrom = start + 120;
  return (start - now) / 1000;
}

function Entering({ still, className = "row", children }: { still: boolean; className?: string; children: React.ReactNode }) {
  const [delay] = useState(() => (still ? 0 : nextTurn()));
  return (
    <motion.div className={className} initial={still ? false : { opacity: 0, y: 36, scale: 0.92 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ ...soft, delay }}>
      {children}
    </motion.div>
  );
}

interface ItemProps {
  item: Exclude<Item, { type: "order" }>;
  still: boolean;
  active: boolean; // its buttons work
  busy: boolean;
  actions: Genie["actions"];
}

/** `memo`: a message that did not change is not drawn again. */
const ChatItem = memo(function ChatItem(props: ItemProps) {
  return <Entering still={props.still} className={props.item.type === "user" ? "row mine" : "row"}><Content {...props} /></Entering>;
});

function Content({ item, active, busy, actions }: ItemProps) {
  switch (item.type) {
    case "user":
      return <p className="bubble user">{item.text}</p>;
    case "assistant":
      return <p className="bubble assistant">{plain(item.text)}</p>;
    case "tool":
      return null; // drawn together, see Steps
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
      const { preview } = item;
      const address = preview.delivery_address;
      return (
        <div className="receipt">
          <h2>{preview.restaurant?.name}</h2>
          <Lines items={preview.items} />
          <p className="total"><span>Total</span><b>{money(preview.total)}</b></p>
          <p className="quiet">For the dishes only. Our data has no delivery fees or taxes.</p>
          <p>
            To {address.address_line ?? `the centre of ${address.city}`}, in {preview.eta_is_approximate && "about "}
            {preview.eta_minutes} minutes.
          </p>
          {preview.warnings.map((warning) => <p key={warning} className="warning">{warning}</p>)}
          {active ? (
            <>
              {preview.needs_extra_approval && <p>This is above your limit, so Genie will ask once more.</p>}
              <button className="go big" disabled={busy} onClick={() => void actions.confirm(preview.confirmation_id, false)}>
                Yes, place this order
              </button>
              <p className="quiet">Or reply yes. Valid until {clock(preview.expires_at)}.</p>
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
            <button className="go big" disabled={busy} onClick={() => void actions.confirm(item.confirmation_id, true)}>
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
              <button className="go" disabled={busy} onClick={() => void actions.say("yes")}>Yes, cancel it</button>
              <button className="plain" disabled={busy} onClick={() => void actions.say("no")}>Keep the order</button>
            </div>
          )}
        </div>
      );
    case "notice":
      return <p className={`notice ${item.reason}`} role="status">{item.text}</p>;
  }
}

/** What Genie really did. Each line opens to show its data; many steps are one line that opens to show them all. */
const Steps = memo(function Steps({ rows, isFolded }: { rows: ToolRow[]; isFolded: boolean }) {
  const [open, setOpen] = useState(false);
  const all = () => groupSteps(rows).map((group) => <Step key={group[0]!.key} group={group} />);
  if (!isFolded) return <ul className="steps">{all()}</ul>;
  return (
    <div className="steps">
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary><Tick ok={rows.some(({ item }) => item.ok)} still={rows[0]!.still} /><span>{sumUp(rows)}</span></summary>
        {open && <ul className="steps">{all()}</ul>}
      </details>
    </div>
  );
}, (before, after) => before.rows.length === after.rows.length && before.rows.every((row, i) => row === after.rows[i]));

function Step({ group }: { group: ToolRow[] }) {
  const [open, setOpen] = useState(false); // the data can be long, so it is built only when opened
  const { item, still } = group[0]!;
  const data = () => [...new Set(group.map(({ item: { input, result } }) => JSON.stringify({ input, result }, null, 2)))];
  return (
    <motion.li initial={still ? false : { opacity: 0, x: -36 }} animate={{ opacity: 1, x: 0 }} transition={soft}>
      <details onToggle={(event) => { event.stopPropagation(); setOpen(event.currentTarget.open); }}>
        <summary>
          <Tick ok={item.ok} still={still} /><span>{item.label}</span>
          {group.length > 1 && <b className="times">{group.length} times</b>}
        </summary>
        {open && (
          <>
            <p><code>{item.name}</code></p>
            {data().map((text) => <pre key={text} tabIndex={0}>{text}</pre>)}
          </>
        )}
      </details>
    </motion.li>
  );
}
