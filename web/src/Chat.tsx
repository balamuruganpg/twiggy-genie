import { useEffect, useRef, useState, type FormEvent } from "react";
import { clock, money, type Account, type Item, type Order } from "./api.js";
import type { Genie } from "./useGenie.js";

const IDEAS = [
  "Spicy veg biryani under ₹300",
  "Light Jain lunch",
  "Dessert that arrives in 30 minutes",
  "Mujhe kuch teekha khana hai",
];

/** The page shows plain text, so bold markers from the AI are removed. */
const plain = (text: string) => text.replaceAll("**", "");

export function Chat({ genie, account }: { genie: Genie; account: Account }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const { items, draft, status, busy } = genie;
  useEffect(() => {
    void end.current?.scrollIntoView({ block: "end" });
  }, [items.length, draft, status]);

  function send(message: string) {
    if (busy || !message.trim()) return;
    setText("");
    void genie.say(message.trim());
  }

  return (
    <section className="chat">
      <div className="log" role="log" aria-label="Chat with Genie">
        {items.length === 0 && (
          <div className="start">
            <h1>What do you feel like{account.name ? `, ${account.name}` : ""}?</h1>
            <p>Name a dish, a mood or a price. I only suggest food that fits your profile.</p>
            <div className="options">
              {IDEAS.map((idea) => <button key={idea} disabled={busy} onClick={() => send(idea)}>{idea}</button>)}
            </div>
          </div>
        )}
        {items.map((item, index) => (
          <ChatItem key={index} item={item} isLast={index === items.length - 1} genie={genie} onAnswer={send} />
        ))}
        {draft && <p className="bubble assistant">{plain(draft)}</p>}
        {busy && !draft && <p className="status"><i /><i /><i /> {status || "Working"}</p>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(event: FormEvent) => { event.preventDefault(); send(text); }}>
        <input
          aria-label="Message to Genie"
          placeholder="Tell Genie what you want"
          value={text}
          maxLength={1000}
          onChange={(event) => setText(event.target.value)}
        />
        <button className="primary" disabled={busy || !text.trim()}>Send</button>
        {items.length > 0 && <button type="button" disabled={busy} onClick={() => void genie.reset()}>New chat</button>}
      </form>
    </section>
  );
}

function ChatItem({ item, isLast, genie, onAnswer }: {
  item: Item;
  isLast: boolean;
  genie: Genie;
  onAnswer(text: string): void;
}) {
  const { pending, busy } = genie;
  /** Only the button that matches the question the server is waiting on can order. */
  const yes = (confirmationId: string, approve: boolean, label: string) => {
    if (pending?.type !== "order") return null;
    if (pending.confirmation_id !== confirmationId || pending.approve_amount !== approve) return null;
    return (
      <button className="primary" disabled={busy} onClick={() => void genie.confirm(confirmationId, approve)}>{label}</button>
    );
  };

  switch (item.type) {
    case "user":
      return <p className="bubble user">{item.text}</p>;
    case "assistant":
      return <p className="bubble assistant">{plain(item.text)}</p>;
    case "tool":
      return (
        <details className={item.ok ? "tool" : "tool failed"}>
          <summary>{item.label}</summary>
          <p><code>{item.name}</code></p>
          <pre tabIndex={0}>{JSON.stringify({ input: item.input, result: item.result }, null, 2)}</pre>
        </details>
      );
    case "question":
      return (
        <div className="bubble assistant">
          <p>{item.question}</p>
          {isLast && item.options.length > 0 && (
            <div className="options">
              {item.options.map((option) => <button key={option} disabled={busy} onClick={() => onAnswer(option)}>{option}</button>)}
            </div>
          )}
        </div>
      );
    case "preview": {
      const { preview, question } = item;
      const address = preview.delivery_address;
      const button = yes(preview.confirmation_id, false, `Yes, order for ${money(preview.total)}`);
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
          {button ? <><p>{question}</p>{button}<p className="quiet">Valid until {clock(preview.expires_at)}</p></>
            : <p className="quiet">This preview is closed.</p>}
        </div>
      );
    }
    case "approval":
      return (
        <div className="receipt approval">
          <p>{item.question}</p>
          {yes(item.confirmation_id, true, "Yes, order at this amount")}
        </div>
      );
    case "cancel":
      return (
        <div className="receipt approval">
          <p>{item.question}</p>
          {isLast && pending?.type === "cancel" && (
            <div className="options">
              <button className="primary" disabled={busy} onClick={() => onAnswer("yes")}>Yes, cancel it</button>
              <button disabled={busy} onClick={() => onAnswer("no")}>Keep the order</button>
            </div>
          )}
        </div>
      );
    case "order":
      return <Placed order={item.order} />;
    case "notice":
      return <p className={`notice ${item.reason}`} role="status">{item.text}</p>;
  }
}

function Placed({ order }: { order: Order }) {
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
