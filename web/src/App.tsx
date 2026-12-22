import { useCallback, useEffect, useRef, useState } from "react";
import { api, getToken, setToken, stream } from "./api";
import { Auth } from "./Auth";
import { Chat } from "./Chat";
import { ProfileForm } from "./ProfileForm";
import { label, Sidebar } from "./Sidebar";
import { speak } from "./voice";
import type { Cart, Msg, Order, User } from "./types";

export default function App() {
  const [user, setUser] = useState<User | null>();
  useEffect(() => {
    if (!getToken()) return setUser(null);
    api<User>("/api/me").then(setUser).catch(() => { setToken(""); setUser(null); });
  }, []);
  if (user === undefined) return <p className="p-6">Loading…</p>;
  if (!user) return <Auth onDone={setUser} />;
  return <Home user={user} setUser={setUser} />;
}

function Home({ user, setUser }: { user: User; setUser: (u: User | null) => void }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [cart, setCart] = useState<Cart>();
  const [orders, setOrders] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [awaitingYes, setAwaitingYes] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [editing, setEditing] = useState(false);
  const voice = useRef(voiceOn);
  voice.current = voiceOn;

  const refresh = useCallback(async () => {
    setCart(await api<Cart>("/api/cart"));
    setOrders((await api<{ orders: Order[] }>("/api/orders")).orders);
  }, []);

  // Live order updates, pushed into the chat. Reconnects if the server restarts.
  useEffect(() => {
    const abort = new AbortController();
    (async () => {
      while (!abort.signal.aborted) {
        try {
          await refresh();
          await stream("/api/orders/stream", (order: Order) => {
            setOrders((old) => [order, ...old.filter((o) => o.order_id !== order.order_id)]);
            setMessages((m) => [...m, { role: "status", text: `Your ${order.restaurant_name} order is ${label(order.status)}` }]);
          }, undefined, abort.signal);
        } catch { /* retry below */ }
        await new Promise((r) => setTimeout(r, 3000));
      }
    })();
    return () => abort.abort();
  }, [refresh]);

  async function send(text: string) {
    setBusy(true);
    setAwaitingYes(false);
    // The reply being streamed. Status lines may arrive in between, so find it by identity.
    let reply: Msg = { role: "genie", text: "", tools: [] };
    const first = reply;
    setMessages((m) => [...m, { role: "user", text }, first]);
    const update = (patch: Partial<Msg>) => {
      const previous = reply;
      const next = (reply = { ...previous, ...patch });
      setMessages((m) => m.map((x) => (x === previous ? next : x)));
    };
    try {
      await stream("/api/chat", (e) => {
        if (e.type === "text") update({ text: reply.text + e.delta });
        if (e.type === "tool_call") update({ tools: [...reply.tools!, { id: e.id, name: e.name, args: e.args }] });
        if (e.type === "tool_result") {
          update({ tools: reply.tools!.map((t) => (t.id === e.id ? { ...t, ok: e.ok, result: e.result } : t)) });
          api<Cart>("/api/cart").then(setCart).catch(() => {});
        }
        if (e.type === "preview") setAwaitingYes(true);
        if (e.type === "error") update({ text: e.message });
      }, { message: text });
      if (voice.current) speak(reply.text);
    } catch (err: any) {
      update({ text: err.message });
    } finally {
      setBusy(false);
      refresh().catch(() => {});
    }
  }

  return (
    <div className="mx-auto max-w-5xl p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-brand">Twiggy Genie</h1>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-stone-600">{user.name} · {user.city} · {user.diet}{user.allergens.length ? ` · no ${user.allergens.join(", ").replaceAll("_", " ")}` : ""}</span>
          <button className="btn-quiet" onClick={() => setEditing(!editing)}>{editing ? "Close" : "Profile"}</button>
          <button className="btn-quiet" onClick={() => { setToken(""); setUser(null); }}>Log out</button>
        </div>
      </header>
      {editing && (
        <div className="card mb-3 max-w-md">
          <ProfileForm initial={user} submitLabel="Save" onSubmit={async (v) => { setUser(await api<User>("/api/me", v, "PUT")); setEditing(false); refresh(); }} />
        </div>
      )}
      <main className="grid gap-4 md:grid-cols-[1fr_300px]">
        <Chat messages={messages} busy={busy} awaitingYes={awaitingYes} voiceOn={voiceOn} setVoiceOn={setVoiceOn} onSend={send}
          onReset={async () => { await api("/api/chat", undefined, "DELETE"); setMessages([]); setAwaitingYes(false); }} />
        <Sidebar cart={cart} orders={orders} onCancel={async (id) => { await api(`/api/orders/${id}/cancel`, {}); refresh(); }} />
      </main>
    </div>
  );
}
