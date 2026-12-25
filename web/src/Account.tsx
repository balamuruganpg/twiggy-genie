import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, errorText, type Account as AccountData } from "./api.js";
import { money } from "./rupees.js";
import { changesIn, type Place } from "./profile-changes.js";
import { Allergies, BudgetInput, CityChoice, DietPlates, type Profile } from "./ProfileFields.js";

const BUDGETS = [null, 300, 500, 1000];

export function Account({ account, onChange, onLogout }: {
  account: AccountData;
  onChange(account: AccountData): void;
  onLogout(): void;
}) {
  const [profile, setProfile] = useState(account);
  const [place, setPlace] = useState<Place | null>(null);
  const [saves, setSaves] = useState(0); // the fields start again from what the server stored
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  const status = useRef<HTMLParagraphElement>(null);
  const changes = changesIn(profile, account, place);
  const set = (change: Partial<AccountData>) => {
    setMessage("");
    setProfile((old) => ({ ...old, ...change }));
  };
  const fields = { value: profile as Profile, set };
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 5_000); // it covers a part of the page
    return () => clearTimeout(timer);
  }, [message]);
  // Leaving the page keeps edits that are not saved yet, but not an old message.
  useEffect(() => () => {
    setMessage("");
    setProblem("");
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!changes || saving) return;
    setSaving(true);
    setProblem("");
    try {
      const saved = await api<AccountData>("PATCH", "/me", changes);
      setProfile(saved);
      setPlace(null);
      setSaves((n) => n + 1);
      onChange(saved);
      setMessage("Saved. Genie uses this from now on.");
      status.current?.focus({ preventScroll: true }); // the button that had the focus goes away
    } catch (error) {
      setProblem(errorText(error));
    }
    setSaving(false);
  }
  function locate() {
    setProblem("");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => setPlace({ lat: coords.latitude, lng: coords.longitude }),
      () => setProblem("Your browser did not share a location. The city centre is used instead."),
    );
  }

  return (
    <section className="view"><div className="page">
      <h1>Profile</h1>
      <form className="profile" onSubmit={(event) => void save(event)}>
        <fieldset className="receipt wide">
          <legend><h2>What do you eat?</h2></legend>
          <DietPlates {...fields} />
        </fieldset>
        <fieldset className="receipt">
          <legend><h2>Allergies</h2></legend>
          <p className="quiet">Tap what you must avoid. Twiggy refuses every dish that contains it.</p>
          <Allergies key={saves} {...fields} />
          <p className="quiet">For anything else, we can only check the name of the dish.</p>
        </fieldset>
        <fieldset className="receipt">
          <legend><h2>Budget per order</h2></legend>
          <label className="amount"><span aria-hidden="true">₹</span><span className="hidden-text">Budget per order in rupees</span><BudgetInput {...fields} /></label>
          <div className="choices">
            {BUDGETS.map((budget) => (
              <label key={budget}>
                <input type="radio" name="budget" checked={profile.budget === budget} onChange={() => set({ budget })} />
                <span>{budget === null ? "No limit" : money(budget)}</span>
              </label>
            ))}
          </div>
          <p className="quiet">Above it, Genie asks you a second time before ordering. Above ₹2,000 it always does.</p>
        </fieldset>
        <fieldset className="receipt wide">
          <legend><h2>Where to deliver</h2></legend>
          <div className="address">
            <label className="field">
              Address
              <input value={profile.address_line ?? ""} maxLength={200} autoComplete="street-address" placeholder="Flat, street, area"
                onChange={(e) => set({ address_line: e.target.value })} />
            </label>
            <label className="field">City<CityChoice {...fields} /></label>
            <button type="button" className="soft" onClick={locate}>Use my location</button>
          </div>
          <p className="quiet" role="status">
            {place ? "Location found. Save to use it."
              : account.lat !== null && !changes?.city ? "Delivery times are measured to your exact location."
              : `Delivery times are measured to the centre of ${profile.city}.`}
          </p>
        </fieldset>
        <fieldset className="receipt wide">
          <legend><h2>Your name</h2></legend>
          <label className="field">
            <span className="hidden-text">Name</span>
            <input value={profile.name ?? ""} maxLength={80} autoComplete="given-name" placeholder="What should Genie call you?" onChange={(e) => set({ name: e.target.value })} />
          </label>
        </fieldset>
        {(changes || message || problem) && (
          <div className="save">
            <p ref={status} tabIndex={-1} role={problem ? "alert" : "status"} className={problem ? "problem" : undefined}>
              {problem || (changes ? "You have changes that are not saved." : message)}
            </p>
            {changes && <button className="go" aria-disabled={saving}>{saving ? "Saving" : "Save"}</button>}
          </div>
        )}
      </form>
      <McpAccess />
      <Leave email={account.email} onLogout={onLogout} />
    </div></section>
  );
}

/** For people who want to order from their own AI assistant. */
function McpAccess() {
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState("");
  useEffect(() => () => setToken(""), []); // shown once: leaving the page hides it
  const create = () =>
    api<{ token: string }>("POST", "/me/mcp-token", {}).then(
      (answer) => {
        setToken(answer.token);
        setProblem("");
      },
      (error: unknown) => setProblem(errorText(error)),
    );
  return (
    <section className="receipt">
      <h2>Use Twiggy in Claude or Cursor</h2>
      <p>
        Add <code>{location.origin}/mcp</code> as an MCP server with a bearer token. The token can order food,
        but it cannot change this profile.
      </p>
      <button className="soft" onClick={() => void create()}>Create token</button>
      {token && (
        <>
          <p role="status"><strong>Copy the token now.</strong> It is shown once, and it replaces any older one.</p>
          <pre tabIndex={0}>{token}</pre>
        </>
      )}
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}

function Leave({ email, onLogout }: { email: string | null; onLogout(): void }) {
  const [problem, setProblem] = useState("");
  return (
    <section className="receipt">
      <h2>{email ?? "Guest account"}</h2>
      {!email && <p>It lives only in this browser. After you log out, it cannot be opened again.</p>}
      <button className="plain" onClick={() => void api("POST", "/auth/logout", {}).then(onLogout, (e: unknown) => setProblem(errorText(e)))}>Log out</button>
      {problem && <p className="problem" role="alert">{problem}</p>}
    </section>
  );
}
