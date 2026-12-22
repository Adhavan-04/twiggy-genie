import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { existsSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { env } from "../env.js";
import { AppError } from "../lib/errors.js";
import { CITIES } from "../lib/geo.js";
import { ALLERGENS, DIETS } from "../lib/rules.js";
import { createUser, issueToken, login, profileSchema, publicUser, updateProfile, userFromToken } from "../services/auth.js";
import { menu, search } from "../services/catalog.js";
import { addToCart, clearCart, viewCart } from "../services/cart.js";
import { cancelOrder, getOrder, listOrders, orderView, placeOrder, previewOrder } from "../services/orders.js";
import { orderEvents } from "../services/events.js";
import { handleMcp } from "../mcp/server.js";
import { resetConversation, runTurn } from "../agent/genie.js";

type Handler = (req: Request, res: Response) => Promise<unknown>;
const h = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => { fn(req, res).catch(next); };
const authed = (fn: (u: Awaited<ReturnType<typeof userFromToken>>, req: Request, res: Response) => Promise<unknown>) =>
  h(async (req, res) => {
    const out = await fn(await userFromToken(req.headers.authorization), req, res);
    if (!res.headersSent) res.json(out);
  });

/** In-memory limiter: slows password guessing and test-user spam on a single instance. */
function rateLimit(max: number, windowMs = 60_000) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const e = hits.get(req.ip!);
    if (!e || e.reset < now) hits.set(req.ip!, { n: 1, reset: now + windowMs });
    else if (++e.n > max) return void res.status(429).json({ error: "RATE_LIMITED", message: "Too many requests, try again in a minute." });
    next();
  };
}

function sse(res: Response) {
  res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  return (data: unknown) => { res.write(`data: ${JSON.stringify(data)}\n\n`); };
}

const num = z.coerce.number().positive().optional();
const searchQuery = z.object({
  query: z.string().optional(), cuisine: z.string().optional(), veg_only: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  max_price: num, min_rating: num, min_spice: num, max_eta_minutes: num, limit: num,
});

export function createApp() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(cors({ origin: env.corsOrigin === "*" ? "*" : env.corsOrigin.split(",") }));
  app.use(express.json({ limit: "100kb" }));

  app.all("/mcp", h(handleMcp));
  app.get("/api/health", (_req, res) => { res.json({ ok: true }); });
  app.get("/api/meta", (_req, res) => { res.json({ cities: CITIES, diets: DIETS, allergens: ALLERGENS }); });

  const authLimit = rateLimit(30);
  app.post("/api/auth/signup", authLimit, h(async (req, res) => {
    const creds = z.object({ email: z.string().email(), password: z.string().min(8).max(100) }).parse(req.body);
    const user = await createUser(creds.email, creds.password, profileSchema.parse(req.body));
    res.status(201).json({ token: await issueToken(user.id), user: publicUser(user) });
  }));
  app.post("/api/auth/login", authLimit, h(async (req, res) => {
    const creds = z.object({ email: z.string(), password: z.string() }).parse(req.body);
    const user = await login(creds.email, creds.password);
    res.json({ token: await issueToken(user.id), user: publicUser(user) });
  }));

  // Required by the brief: a fresh user with the given profile, for automated tests.
  app.post("/api/eval/token", rateLimit(120), h(async (req, res) => {
    const p = z.object({
      diet: z.enum(DIETS).default("nonveg"), allergens: z.array(z.string()).default([]),
      city: z.string().default("Bengaluru"), budget: z.number().int().positive().default(500),
    }).parse(req.body ?? {});
    const id = randomBytes(8).toString("hex");
    const city = CITIES.find((c) => c.toLowerCase() === p.city.toLowerCase()) ?? p.city;
    const user = await createUser(`eval-${id}@eval.local`, randomBytes(24).toString("hex"),
      profileSchema.parse({ ...p, city, name: "Eval User", address: `12 Test Street, ${city}` }));
    res.json({ token: await issueToken(user.id) });
  }));

  app.get("/api/me", authed(async (u) => publicUser(u)));
  app.put("/api/me", authed(async (u, req) => publicUser(await updateProfile(u.id, profileSchema.parse(req.body)))));

  app.get("/api/restaurants", authed(async (u, req) => ({ restaurants: await search(u, searchQuery.parse(req.query)) })));
  app.get("/api/restaurants/:id/menu", authed(async (u, req) => menu(u, req.params.id)));

  app.get("/api/cart", authed(async (u) => viewCart(u)));
  app.post("/api/cart/items", authed(async (u, req) => addToCart(u, z.object({
    dish_id: z.string(), quantity: z.number().int().min(0).default(1), mode: z.enum(["add", "set"]).default("add"), replace_cart: z.boolean().default(false),
  }).parse(req.body))));
  app.delete("/api/cart", authed(async (u) => { await clearCart(u.id); return viewCart(u); }));

  app.post("/api/orders/preview", authed(async (u) => previewOrder(u)));
  app.post("/api/orders", authed(async (u, req) => {
    const b = z.object({ confirmation_id: z.string(), confirm_high_value: z.boolean().default(false) }).parse(req.body);
    return placeOrder(u, b.confirmation_id, b.confirm_high_value);
  }));
  app.get("/api/orders", authed(async (u) => ({ orders: await listOrders(u.id) })));
  app.get("/api/orders/stream", authed(async (u, req, res) => {
    const send = sse(res);
    const listener = (order: unknown) => send(order);
    orderEvents.on(u.id, listener);
    const beat = setInterval(() => res.write(": ping\n\n"), 25_000);
    req.on("close", () => { clearInterval(beat); orderEvents.off(u.id, listener); });
  }));
  app.get("/api/orders/:id", authed(async (u, req) => orderView(await getOrder(u.id, req.params.id))));
  app.post("/api/orders/:id/cancel", authed(async (u, req) => cancelOrder(u.id, req.params.id)));

  const busy = new Set<string>(); // one chat turn at a time per user
  app.post("/api/chat", rateLimit(120), authed(async (u, req, res) => {
    const { message } = z.object({ message: z.string().trim().min(1).max(1000) }).parse(req.body);
    if (busy.has(u.id)) throw new AppError("BUSY", "Still working on your last message.", 409);
    busy.add(u.id);
    const send = sse(res);
    try {
      await runTurn(u, req.headers.authorization!.slice(7), message, send);
    } catch (e) {
      console.error(e);
      send({ type: "error", message: "Genie hit a problem. Please try again." });
    } finally {
      busy.delete(u.id);
      send({ type: "done" });
      res.end();
    }
  }));
  app.delete("/api/chat", authed(async (u) => { await resetConversation(u.id); return { ok: true }; }));

  // Serve the built web app when present, so one deployment can host everything.
  const webDist = fileURLToPath(new URL("../../../web/dist", import.meta.url));
  if (existsSync(webDist)) app.use(express.static(webDist));

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return void res.end();
    if (err instanceof AppError) return void res.status(err.status).json({ error: err.code, message: err.message });
    if (err instanceof z.ZodError)
      return void res.status(400).json({ error: "BAD_INPUT", message: err.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
    if (err?.type === "entity.parse.failed") return void res.status(400).json({ error: "BAD_JSON", message: "Invalid JSON." });
    console.error(err);
    res.status(500).json({ error: "INTERNAL", message: "Something went wrong." });
  });
  return app;
}
