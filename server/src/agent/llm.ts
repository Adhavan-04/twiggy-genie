/** Minimal streaming client for any OpenAI-compatible chat API. */
import { env } from "../env.js";

export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
  extra_content?: unknown; // Gemini "thought signature": must be echoed back unchanged
}
export type Message =
  | { role: "system" | "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[] }
  | { role: "tool"; content: string; tool_call_id: string };

export interface ToolSpec { type: "function"; function: { name: string; description?: string; parameters: unknown } }
export interface Completion { content: string; toolCalls: ToolCall[]; inputTokens: number; outputTokens: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function complete(messages: Message[], tools: ToolSpec[], onText: (t: string) => void): Promise<Completion> {
  if (!env.llmApiKey) throw new Error("LLM_API_KEY is not set.");
  let res: Response | undefined;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`${env.llmBaseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${env.llmApiKey}` },
      body: JSON.stringify({ model: env.llmModel, messages, tools, stream: true, stream_options: { include_usage: true } }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) break;
    const body = await res.text();
    if (attempt >= 4 || (res.status !== 429 && res.status < 500)) throw new Error(`LLM error ${res.status}: ${body.slice(0, 300)}`);
    await sleep(5000 * 2 ** attempt); // 5, 10, 20, 40s: long enough to outlast a per-minute limit
  }

  const out: Completion = { content: "", toolCalls: [], inputTokens: 0, outputTokens: 0 };
  const calls = new Map<number, ToolCall>();
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") continue;
      const json = JSON.parse(data);
      if (json.usage) { out.inputTokens = json.usage.prompt_tokens ?? 0; out.outputTokens = json.usage.completion_tokens ?? 0; }
      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) { out.content += delta.content; onText(delta.content); }
      for (const [i, part] of (delta.tool_calls ?? []).entries()) {
        // Some providers omit `index` and send each call whole, so fall back to its id.
        const key: number = part.index ?? (part.id ? calls.size : i);
        const call = calls.get(key) ?? { id: "", type: "function" as const, function: { name: "", arguments: "" } };
        if (part.id) call.id = part.id;
        if (part.function?.name) call.function.name = part.function.name;
        if (part.function?.arguments) call.function.arguments += part.function.arguments;
        if (part.extra_content) call.extra_content = part.extra_content;
        calls.set(key, call);
      }
    }
  }
  out.toolCalls = [...calls.values()].map((c, i) => ({ ...c, id: c.id || `call_${Date.now()}_${i}` }));
  return out;
}