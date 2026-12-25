import { useEffect, useRef, useState } from "react";
import { DEMO_EMAIL } from "../../src/constants.js";
import { api, ApiError, errorText, type Account } from "./api.js";
import { firstSentence, setups } from "./mcp-setup.js";

interface Tool { name: string; description: string }
interface Props { account: Account | null } // null: nobody is logged in yet

const ADDRESS = `${location.origin}/mcp`;

/** The button that opens the card. It stands on the welcome page, in the menu and on Profile. */
export function McpLink({ account, children = "Use Twiggy in Claude or Cursor" }: Props & { children?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="mcp-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>{children}</button>
      {open && <McpCard account={account} onClose={() => setOpen(false)} />}
    </>
  );
}

/** Everything needed to order from another AI assistant. A new token disappears with the card. */
function McpCard({ account, onClose }: Props & { onClose(): void }) {
  const box = useRef<HTMLDialogElement>(null);
  const [tools, setTools] = useState<Tool[]>([]);
  const [active, setActive] = useState(false); // the person has a token that works
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const isDemo = account?.email === DEMO_EMAIL;
  const canHaveToken = account !== null && !isDemo;

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    await work().catch((error: unknown) => setProblem(errorText(error) + (error instanceof ApiError ? ` ${error.hint}` : "")));
    setBusy(false);
  }
  useEffect(() => {
    if (!box.current!.open) box.current!.showModal();
    void attempt(async () => setTools((await api<{ tools: Tool[] }>("GET", "/mcp/tools")).tools));
    if (canHaveToken) void attempt(async () => setActive((await api<{ active: boolean }>("GET", "/me/mcp-token")).active));
  }, [canHaveToken]);

  const create = () => attempt(async () => {
    setToken((await api<{ token: string }>("POST", "/me/mcp-token", {})).token);
    setActive(true);
    setMessage("Your token is in the setup below. It is shown only now, and works for 90 days or until you revoke it.");
  });
  const revoke = () => attempt(async () => {
    await api("DELETE", "/me/mcp-token");
    setToken("");
    setActive(false);
    setMessage("Revoked. An assistant that used this token can no longer connect.");
  });

  return (
    // A click outside the card lands on the dialog itself.
    <dialog ref={box} className="mcp" aria-labelledby="mcp-title" onClose={onClose} onClick={(e) => e.target === box.current && box.current.close()}>
      <div>
        <header>
          <h2 id="mcp-title">Use Twiggy in Claude or Cursor</h2>
          <button type="button" className="soft" onClick={() => box.current?.close()}>Close</button>
        </header>
        <p>Your own AI assistant can order here too, over MCP. The same diet, allergy and budget checks apply.</p>
        <section>
          <h3>Address</h3>
          <Copyable text={ADDRESS} what="address" />
        </section>
        <section>
          <h3>Your token</h3>
          {!account && <p>Start as a guest or log in first. Then open this card again to create your token.</p>}
          {isDemo && <p>The demo login is shared, so it has no token. Log out and start as a guest to get your own.</p>}
          {canHaveToken && (
            <>
              <p>{active && !token ? "You have a token that works. " : ""}It lets an assistant order food as you, but not change your profile. Keep it private.</p>
              <div className="options">
                <button type="button" className="soft" disabled={busy} onClick={() => void create()}>{active ? "Replace token" : "Create token"}</button>
                {active && <button type="button" className="plain" disabled={busy} onClick={() => void revoke()}>Revoke token</button>}
              </div>
            </>
          )}
          <p role="status"><b>{message}</b></p>
          {problem && <p className="problem" role="alert">{problem}</p>}
        </section>
        {setups(ADDRESS, token || "<token>").map(({ client, how, text }) => (
          <section key={client}>
            <h3>{client}</h3>
            <p>{how}</p>
            <Copyable text={text} what={`${client} setup`} />
          </section>
        ))}
        {tools.length > 0 && (
          <section>
            <h3>The {tools.length} tools</h3>
            <ul>{tools.map(({ name, description }) => <li key={name}><code>{name}</code> {firstSentence(description)}</li>)}</ul>
          </section>
        )}
      </div>
    </dialog>
  );
}

function Copyable({ text, what }: { text: string; what: string }) {
  const [copied, setCopied] = useState(""); // what was copied, so a changed text can be copied again
  const [failed, setFailed] = useState(false);
  const copy = () => navigator.clipboard.writeText(text).then(() => setCopied(text), () => setFailed(true));
  return (
    <div className="copyable">
      <pre tabIndex={0}>{text}</pre>
      <button type="button" className="soft" aria-label={`Copy the ${what}`} onClick={() => void copy()}>{copied === text ? "Copied" : "Copy"}</button>
      <span className="hidden-text" role="status">{copied === text ? `The ${what} is copied.` : ""}</span>
      {failed && <p className="problem" role="alert">Your browser did not allow copying. Select the text instead.</p>}
    </div>
  );
}
