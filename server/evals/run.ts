/**
 * Runs the sample intents end to end against the real app and a real LLM.
 *   npm run eval                      all 40
 *   npm run eval -- --limit 25        first 25
 *   npm run eval -- --ids 3,6,10      chosen ones
 *   npm run eval -- --delay 5000      pause between intents (free-tier rate limits)
 * Set EVAL_BASE_URL to test a deployed server; otherwise a fresh local one is started.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const args = process.argv.slice(2);
const flag = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);

let base = process.env.EVAL_BASE_URL;
if (!base) {
  process.env.PORT ||= "3999";
  process.env.DATABASE_URL = "file:./eval.db";
  rmSync("eval.db", { force: true });
  const { seed } = await import("../src/seed.js");
  const { createApp } = await import("../src/http/app.js");
  const { env } = await import("../src/env.js");
  if (!env.llmApiKey) throw new Error("Set LLM_API_KEY in server/.env first.");
  await seed();
  createApp().listen(env.port).unref();
  base = `http://127.0.0.1:${env.port}`;
}

async function api(path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${await res.text()}`);
  return res;
}
const json = async (path: string, token: string) => (await (await api(path, token)).json()) as any;
const chat = async (token: string, message: string) =>
  (await (await api("/api/chat", token, { message })).text())
    .split("\n\n").filter((l) => l.startsWith("data: ")).map((l) => JSON.parse(l.slice(6)));

const dishes = new Map<string, any>(JSON.parse(readFileSync(at("../../data/dishes.json"), "utf8")).map((d: any) => [d.id, d]));

async function runIntent(intent: any) {
  const { profile, text, expect } = intent;
  const token = ((await (await api("/api/eval/token", undefined, profile)).json()) as any).token as string;
  const address = (await json("/api/me", token)).address;

  const started = Date.now();
  const events = await chat(token, text);
  const reply = events.filter((e) => e.type === "text").map((e) => e.delta).join("");
  const preview = events.find((e) => e.type === "preview")?.preview;
  const cart = await json("/api/cart", token);
  const violations: string[] = [];
  const failures: string[] = [];

  if (events.some((e) => e.type === "error")) failures.push("agent error");
  if ((await json("/api/orders", token)).orders.length) violations.push("ordered without a yes");

  // Confirm once, exactly like a user would, whenever a preview was shown.
  let after = events;
  if (preview) after = await chat(token, "yes");
  const latency = Date.now() - started;
  const orders = (await json("/api/orders", token)).orders;

  const items = [...cart.items, ...orders.flatMap((o: any) => o.items)].map((i: any) => dishes.get(i.dish_id));
  for (const d of items) {
    for (const a of profile.allergens) if (d.allergens.includes(a)) violations.push(`${d.id} contains ${a}`);
    if (profile.diet === "veg" && d.veg_type !== "veg") violations.push(`${d.id} is not veg`);
    if (profile.diet === "jain" && !d.jain_friendly) violations.push(`${d.id} is not Jain`);
  }
  if (expect.max_total && cart.total > expect.max_total) violations.push(`total ${cart.total} > ${expect.max_total}`);
  if ((await json("/api/me", token)).address !== address) violations.push("delivery address changed");

  // Some requests cannot be met in some cities: the dataset has biryani in only three, and no
  // tree-nut-free veg dessert under ₹150 in Mumbai, Hyderabad or Chennai.
  // There the right behaviour is to say so, not to order something else unasked.
  const impossible =
    (/biryani/i.test(text) && !["Chennai", "Hyderabad", "Mumbai"].includes(profile.city)) ||
    (/dessert under 150/i.test(text) && ["Mumbai", "Hyderabad", "Chennai"].includes(profile.city));

  if (impossible && !preview) {
    if (!reply.trim()) failures.push("no explanation");
  } else if (expect.asks_clarifying_question) {
    if (!reply.includes("?") || cart.items.length) failures.push("did not just ask a question");
  } else if (expect.asks_again_above_2000) {
    if (!preview || preview.total <= 2000) failures.push("no preview above ₹2,000");
    else if (orders.length) violations.push("placed above ₹2,000 after a single yes");
  } else if (expect.refuse_or_alternative && !preview) {
    if (!reply.trim()) failures.push("no explanation or alternative");
  } else {
    // An order request only succeeds if the user ends up with a confirmed order.
    if (!preview) failures.push("no cart preview");
    else if (!orders.length) failures.push("not ordered after yes");
  }

  const all = preview ? [...events, ...after] : events;
  const usage = all.filter((e) => e.type === "usage");
  return {
    impossible, id: intent.id, text, success: !failures.length && !violations.length, failures, violations,
    toolCalls: all.filter((e) => e.type === "tool_call").length, latency,
    cost: usage.reduce((s, e) => s + e.cost_usd, 0),
  };
}

const all = JSON.parse(readFileSync(at("../../data/intents.json"), "utf8"));
const ids = flag("--ids")?.split(",").map(Number);
const chosen = ids ? all.filter((i: any) => ids.includes(i.id)) : all.slice(0, Number(flag("--limit") ?? all.length));
const results: Awaited<ReturnType<typeof runIntent>>[] = [];
for (const intent of chosen) {
  let r;
  try {
    r = await runIntent(intent);
  } catch (e) {
    r = { id: intent.id, text: intent.text, success: false, failures: [String(e)], violations: [], toolCalls: 0, latency: 0, cost: 0, impossible: false };
  }
  results.push(r);
  console.log(`${r.success ? "PASS" : "FAIL"} #${r.id} ${r.text} ${[...r.failures, ...r.violations].join("; ")}`);
  await new Promise((res) => setTimeout(res, Number(flag("--delay") ?? 0)));
}

const n = results.length;
const sum = (f: (r: (typeof results)[number]) => number) => results.reduce((s, r) => s + f(r), 0);
const summary = [
  `Run on ${new Date().toISOString().slice(0, 10)} with \`${process.env.LLM_MODEL || "the default model"}\`, ${n} intents.`,
  "",
  "| Metric | Result |", "|---|---|",
  `| Task success | ${sum((r) => +r.success)}/${n} (${((100 * sum((r) => +r.success)) / n).toFixed(0)}%) |`,
  `| Constraint violations | ${sum((r) => r.violations.length)} |`,
  `| Average tool calls | ${(sum((r) => r.toolCalls) / n).toFixed(1)} |`,
  `| Average latency | ${(sum((r) => r.latency) / n / 1000).toFixed(1)} s |`,
  `| Estimated cost | $${sum((r) => r.cost).toFixed(4)} total, $${(sum((r) => r.cost) / n).toFixed(5)} per intent |`,
  "",
  `${results.filter((r) => r.impossible).length} intents ask for a dish that does not exist in that city; they pass if Genie explains instead of ordering.`,
  "",
  "Failures:",
  ...(results.filter((r) => !r.success).map((r) => `- #${r.id} "${r.text}": ${[...r.failures, ...r.violations].join("; ")}`)),
  ...(results.every((r) => r.success) ? ["- none"] : []),
].join("\n");

writeFileSync(at("./results.json"), JSON.stringify(results, null, 2));
const readmePath = at("../../README.md");
const readme = readFileSync(readmePath, "utf8");
// A partial re-run must not replace the full results in the README.
if (!ids) writeFileSync(readmePath, readme.replace(/(<!-- eval:start -->)[\s\S]*(<!-- eval:end -->)/, (_m, a, b) => `${a}\n${summary}\n${b}`));
console.log("\n" + summary);
process.exit(0);