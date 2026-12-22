import { useState, type FormEvent } from "react";
import { api, setToken } from "./api";
import { ProfileForm } from "./ProfileForm";
import type { User } from "./types";

export function Auth({ onDone }: { onDone: (u: User) => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [error, setError] = useState("");
  const enter = (r: { token: string; user: User }) => { setToken(r.token); onDone(r.user); };

  async function login(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const f = new FormData(e.currentTarget);
    try { enter(await api("/api/auth/login", { email: f.get("email"), password: f.get("password") })); }
    catch (err: any) { setError(err.message); }
  }

  return (
    <main className="mx-auto max-w-md p-6">
      <h1 className="text-3xl font-bold text-brand">Twiggy Genie</h1>
      <p className="mb-5 mt-1 text-stone-600">Say what you feel like eating. Genie finds it, and orders only after your yes.</p>
      <div className="card">
        {mode === "login" ? (
          <form onSubmit={login} className="space-y-3">
            <input className="field" name="email" type="email" required placeholder="Email" />
            <input className="field" name="password" type="password" required placeholder="Password" />
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <button className="btn w-full">Log in</button>
          </form>
        ) : (
          <ProfileForm signup submitLabel="Create account" onSubmit={async (v) => enter(await api("/api/auth/signup", v))} />
        )}
      </div>
      <button className="mt-3 text-sm underline" onClick={() => setMode(mode === "login" ? "signup" : "login")}>
        {mode === "login" ? "New here? Create an account" : "Have an account? Log in"}
      </button>
    </main>
  );
}
