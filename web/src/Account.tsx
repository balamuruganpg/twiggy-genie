import { useState, type FormEvent } from "react";
import { api, errorText, type Account as AccountData } from "./api.js";
import { ProfileFields } from "./ProfileFields.js";

export function Account({ account, onChange, onLogout }: {
  account: AccountData;
  onChange(account: AccountData): void;
  onLogout(): void;
}) {
  const [profile, setProfile] = useState(account);
  const [place, setPlace] = useState<{ lat: number; lng: number } | null>(null);
  const [message, setMessage] = useState("");
  const [problem, setProblem] = useState("");
  const [token, setToken] = useState("");

  async function attempt(work: () => Promise<string>) {
    setMessage("");
    setProblem("");
    await work().then(setMessage, (error: unknown) => setProblem(errorText(error)));
  }
  const save = () =>
    attempt(async () => {
      const { name, diet, allergens, city, budget, address_line } = profile;
      const moved = city !== account.city || address_line !== account.address_line;
      const saved = await api<AccountData>("PATCH", "/me", {
        name: name?.trim() || null,
        diet, allergens, budget,
        // The server forgets the old location when the address changes, so send it only then.
        ...((moved || place) && { city, address_line: address_line?.trim() || null, ...place }),
      });
      setProfile(saved);
      setPlace(null);
      onChange(saved);
      return "Saved.";
    });
  const locate = () =>
    attempt(() =>
      new Promise((resolve, reject) =>
        navigator.geolocation.getCurrentPosition(
          ({ coords }) => {
            setPlace({ lat: coords.latitude, lng: coords.longitude });
            resolve("Location found. Save to use it.");
          },
          () => reject(new Error("Your browser did not share a location. The city centre is used instead.")),
        ),
      ),
    );

  return (
    <section className="view"><div className="page narrow">
      <h1>Profile</h1>
      <p className="quiet">{account.email ?? "Guest account, only in this browser"}</p>
      <form onSubmit={(event: FormEvent) => { event.preventDefault(); void save(); }}>
        <label className="field">
          Name
          <input value={profile.name ?? ""} maxLength={80} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
        </label>
        <ProfileFields value={profile} onChange={(change) => setProfile({ ...profile, ...change })} />
        <label className="field">
          Delivery address
          <input value={profile.address_line ?? ""} maxLength={200} autoComplete="street-address"
            onChange={(e) => setProfile({ ...profile, address_line: e.target.value })} />
        </label>
        <button type="button" onClick={() => void locate()}>Use my location</button>
        <button className="primary">Save profile</button>
      </form>
      {message && <p className="notice info" role="status">{message}</p>}
      {problem && <p className="problem" role="alert">{problem}</p>}

      <h2>Use Twiggy in Claude or Cursor</h2>
      <p>
        Add <code>{location.origin}/mcp</code> as an MCP server with a bearer token. The token can order food,
        but it cannot change this profile.
      </p>
      <button onClick={() => void attempt(async () => {
        setToken((await api<{ token: string }>("POST", "/me/mcp-token", {})).token);
        return "Copy the token now. It is shown once, and it replaces any older one.";
      })}>Create token</button>
      {token && <pre tabIndex={0}>{token}</pre>}

      <h2>Leave</h2>
      {!account.email && <p>A guest account cannot be opened again after you log out.</p>}
      <button onClick={() => void api("POST", "/auth/logout", {}).then(onLogout, (e: unknown) => setProblem(errorText(e)))}>Log out</button>
    </div></section>
  );
}
