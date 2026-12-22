import { useState, type FormEvent } from "react";
import { api, ApiError, errorText } from "./api.js";
import { NEW_PROFILE, ProfileFields } from "./ProfileFields.js";

type Mode = "guest" | "signup" | "login";
const ACTION: Record<Mode, string> = { guest: "Try it now", signup: "Create account", login: "Log in" };

export function Welcome({ onDone }: { onDone(): Promise<void> }) {
  const [mode, setMode] = useState<Mode>("guest");
  const [profile, setProfile] = useState(NEW_PROFILE);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setProblem("");
    const login = { email, password };
    const body = mode === "guest" ? profile : mode === "signup" ? { ...profile, ...login } : login;
    try {
      await api("POST", `/auth/${mode}`, body);
      await onDone();
    } catch (error) {
      setProblem(errorText(error) + (error instanceof ApiError ? ` ${error.hint}` : ""));
      setBusy(false);
    }
  }

  return (
    <div className="welcome">
      <section className="pitch">
        <span className="logo"><img src="/leaf.svg" alt="" /> Twiggy</span>
        <h1>Say what you feel like. Genie finds it, you say yes.</h1>
        <p>
          Every dish is checked against your diet and allergies. You see the full order first, and
          nothing is placed until you agree.
        </p>
      </section>
      <form onSubmit={(event) => void submit(event)}>
        <div className="modes" role="group" aria-label="How to start">
          {(["guest", "signup", "login"] as const).map((id) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => { setMode(id); setProblem(""); }}>
              {id === "guest" ? "Guest" : id === "signup" ? "Sign up" : "Log in"}
            </button>
          ))}
        </div>
        {mode !== "guest" && (
          <>
            <label className="field">
              Email
              <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              Password
              <input
                type="password"
                required
                minLength={mode === "signup" ? 8 : undefined}
                autoComplete={mode === "signup" ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
          </>
        )}
        {mode !== "login" && <ProfileFields value={profile} onChange={setProfile} />}
        {problem && <p className="problem" role="alert">{problem}</p>}
        <button className="primary" disabled={busy}>{busy ? "One moment…" : ACTION[mode]}</button>
        {mode === "guest" && <p className="quiet">No email needed. Your guest account stays in this browser for 7 days.</p>}
      </form>
    </div>
  );
}
