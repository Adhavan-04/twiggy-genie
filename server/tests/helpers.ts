import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { rmSync } from "node:fs";
import { createServer, type Server } from "node:http";

/** Must run before the app is imported, because env is read once. */
export async function startApp(port: number, extra: Record<string, string> = {}) {
  rmSync(`test-${port}.db`, { force: true });
  Object.assign(process.env, { PORT: String(port), DATABASE_URL: `file:./test-${port}.db`, ...extra });
  const { seed } = await import("../src/seed.js");
  const { createApp } = await import("../src/http/app.js");
  await seed();
  const server: Server = createApp().listen(port);
  const base = `http://127.0.0.1:${port}`;
  return {
    base,
        close: () => { server.close(); try { rmSync(`test-${port}.db`, { force: true }); } catch { /* Windows keeps the file locked; it is removed on the next run */ } },
    async api(path: string, token?: string, body?: unknown, method?: string) {
      const res = await fetch(base + path, {
        method: method ?? (body ? "POST" : "GET"),
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, body: (await res.json()) as any };
    },
    async token(profile: object) {
      return (await this.api("/api/eval/token", undefined, profile)).body.token as string;
    },
    async chat(token: string, message: string) {
      const res = await fetch(`${base}/api/chat`, {
        method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ message }),
      });
      return (await res.text()).split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));
    },
    async mcp(token: string) {
      const client = new Client({ name: "test", version: "1" });
      await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
      await client.listTools(); // makes the client validate structured output against the schemas
      return async (name: string, args: Record<string, unknown> = {}) => {
        const r: any = await client.callTool({ name, arguments: args });
        return { ok: !r.isError, data: r.structuredContent ?? JSON.parse(r.content[0].text) };
      };
    },
  };
}

/** A scripted stand-in for the LLM: each request gets the next step. */
export async function fakeLlm(port: number) {
  const script: { text?: string; calls?: [string, object][] }[] = [];
  const requests: any[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      requests.push(JSON.parse(body));
      const step = script.shift() ?? { text: "ok" };
      const delta = {
        content: step.text,
        tool_calls: step.calls?.map(([name, args], index) => ({ index, id: `c${requests.length}_${index}`, type: "function", function: { name, arguments: JSON.stringify(args) } })),
      };
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.end(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((r) => server.listen(port, r));
  return { script, requests, url: `http://127.0.0.1:${port}`, close: () => server.close() };
}
