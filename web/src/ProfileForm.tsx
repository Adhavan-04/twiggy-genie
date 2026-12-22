import { useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import type { User } from "./types";

interface Meta { cities: string[]; diets: string[]; allergens: string[] }

export function ProfileForm({ initial, signup, submitLabel, onSubmit }: {
  initial?: User; signup?: boolean; submitLabel: string; onSubmit: (values: any) => Promise<void>;
}) {
  const [meta, setMeta] = useState<Meta>();
  const [v, setV] = useState({
    email: "", password: "", name: initial?.name ?? "", address: initial?.address ?? "", city: initial?.city ?? "Bengaluru",
    diet: initial?.diet ?? "veg", allergens: initial?.allergens ?? [], budget: initial?.budget ?? 500,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Meta>("/api/meta").then(setMeta).catch((e) => setError(e.message)); }, []);
  const set = (patch: Partial<typeof v>) => setV((old) => ({ ...old, ...patch }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try { await onSubmit(v); } catch (err: any) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {signup && <>
        <input className="field" type="email" required placeholder="Email" value={v.email} onChange={(e) => set({ email: e.target.value })} />
        <input className="field" type="password" required minLength={8} placeholder="Password (8+ characters)" value={v.password} onChange={(e) => set({ password: e.target.value })} />
      </>}
      <input className="field" required placeholder="Name" value={v.name} onChange={(e) => set({ name: e.target.value })} />
      <input className="field" required placeholder="Delivery address" value={v.address} onChange={(e) => set({ address: e.target.value })} />
      <div className="grid grid-cols-3 gap-2">
        <select aria-label="City" className="field" value={v.city} onChange={(e) => set({ city: e.target.value })}>{meta?.cities.map((c) => <option key={c}>{c}</option>)}</select>
        <select aria-label="Diet" className="field" value={v.diet} onChange={(e) => set({ diet: e.target.value })}>{meta?.diets.map((d) => <option key={d}>{d}</option>)}</select>
        <input aria-label="Budget in rupees" className="field" type="number" min={1} required value={v.budget} onChange={(e) => set({ budget: Number(e.target.value) })} />
      </div>
      <fieldset className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
        <legend className="mb-1 font-medium">Allergens to avoid</legend>
        {meta?.allergens.map((a) => (
          <label key={a} className="flex items-center gap-1">
            <input type="checkbox" checked={v.allergens.includes(a)}
              onChange={(e) => set({ allergens: e.target.checked ? [...v.allergens, a] : v.allergens.filter((x) => x !== a) })} />
            {a.replace("_", " ")}
          </label>
        ))}
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button className="btn w-full" disabled={busy}>{submitLabel}</button>
    </form>
  );
}
