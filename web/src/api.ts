const BASE = import.meta.env.VITE_API_URL ?? "";

let token = "";
try { token = localStorage.getItem("twiggy_token") ?? ""; } catch { /* storage blocked */ }
export const getToken = () => token;
export function setToken(t: string) {
  token = t;
  try { t ? localStorage.setItem("twiggy_token", t) : localStorage.removeItem("twiggy_token"); } catch { /* ignore */ }
}

const headers = () => ({ "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) });

export async function api<T = any>(path: string, body?: unknown, method?: string): Promise<T> {
  const res = await fetch(BASE + path, { method: method ?? (body ? "POST" : "GET"), headers: headers(), body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message ?? "Request failed"), { status: res.status });
  return data as T;
}

/** Server-sent events over fetch, so the token can travel in a header (EventSource cannot). */
export async function stream(path: string, onEvent: (e: any) => void, body?: unknown, signal?: AbortSignal) {
  const res = await fetch(BASE + path, { method: body ? "POST" : "GET", headers: headers(), body: body ? JSON.stringify(body) : undefined, signal });
  if (!res.ok || !res.body) throw new Error((await res.json().catch(() => ({}))).message ?? "Request failed");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += value;
    const parts = buffer.split("\n\n");
    buffer = parts.pop()!;
    for (const p of parts) if (p.startsWith("data: ")) onEvent(JSON.parse(p.slice(6)));
  }
}
