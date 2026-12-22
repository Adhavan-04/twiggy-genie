import { useEffect, useRef, useState, type FormEvent } from "react";
import { canListen, listen } from "./voice";
import type { Msg, Tool } from "./types";

function suggestions() {
  const h = new Date().getHours();
  const meal = h < 11 ? "a South Indian breakfast under ₹200" : h < 16 ? "a filling lunch under ₹350" : h < 19 ? "an evening snack under ₹200" : h < 23 ? "dinner under ₹400" : "something sweet for late night";
  return [`Get me ${meal}`, "Something spicy that arrives in 30 minutes", "Mera usual mangwa do"];
}

function Trace({ tools }: { tools: Tool[] }) {
  return (
    <ul className="mb-2 space-y-1 font-mono text-xs">
      {tools.map((t) => (
        <li key={t.id}>
          <details>
            <summary className="cursor-pointer text-stone-600">
              {t.ok === undefined ? "⏳" : t.ok ? "✓" : "✗"} {t.name}
              {t.ok === false && <span className="text-red-700"> {(t.result as any)?.message}</span>}
            </summary>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded bg-stone-100 p-2">{JSON.stringify({ args: t.args, result: t.result }, null, 2)}</pre>
          </details>
        </li>
      ))}
    </ul>
  );
}

export function Chat({ messages, busy, awaitingYes, voiceOn, setVoiceOn, onSend, onReset }: {
  messages: Msg[]; busy: boolean; awaitingYes: boolean; voiceOn: boolean; setVoiceOn: (v: boolean) => void;
  onSend: (text: string) => void; onReset: () => void;
}) {
  const [text, setText] = useState("");
  const [hearing, setHearing] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages]);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim() || busy) return;
    onSend(text.trim());
    setText("");
  }

  return (
    <section className="card flex h-[75vh] flex-col">
      <div aria-live="polite" className="flex-1 space-y-3 overflow-y-auto pr-1">
        {!messages.length && (
          <div className="mt-8 space-y-2 text-center">
            <p className="text-stone-600">What are you in the mood for?</p>
            {suggestions().map((s) => <button key={s} className="btn-quiet mx-auto block" onClick={() => onSend(s)}>{s}</button>)}
          </div>
        )}
        {messages.map((m, i) => m.role === "status" ? (
          <p key={i} className="text-center text-xs text-stone-500">{m.text}</p>
        ) : (
          <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
            <div className={`max-w-[85%] rounded-2xl px-4 py-2 text-sm ${m.role === "user" ? "bg-brand text-white" : "bg-cream"}`}>
              {m.tools && <Trace tools={m.tools} />}
              <p className="whitespace-pre-wrap">{m.text || (busy && i === messages.length - 1 ? "Thinking…" : "")}</p>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      {awaitingYes && !busy && (
        <div className="flex gap-2 pt-2">
          <button className="btn" onClick={() => onSend("yes")}>Yes, place order</button>
          <button className="btn-quiet" onClick={() => onSend("no")}>Not now</button>
        </div>
      )}
      <form onSubmit={submit} className="flex gap-2 pt-3">
        <input className="field" maxLength={1000} aria-label="Message" placeholder="Order in English or Hinglish" value={text} onChange={(e) => setText(e.target.value)} />
        {canListen && (
          <button type="button" className="btn-quiet" aria-label="Speak your order" disabled={busy || hearing}
            onClick={() => { setHearing(true); setVoiceOn(true); listen(onSend, () => setHearing(false)); }}>
            {hearing ? "…" : "🎤"}
          </button>
        )}
        <button className="btn" disabled={busy || !text.trim()}>Send</button>
      </form>
      <div className="flex justify-between pt-2 text-xs text-stone-500">
        <label className="flex items-center gap-1"><input type="checkbox" checked={voiceOn} onChange={(e) => setVoiceOn(e.target.checked)} /> Read replies aloud</label>
        <button className="underline" onClick={onReset} disabled={busy}>New chat</button>
      </div>
    </section>
  );
}
