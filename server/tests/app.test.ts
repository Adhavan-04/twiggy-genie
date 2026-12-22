import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeLlm, startApp } from "./helpers.js";

let app: Awaited<ReturnType<typeof startApp>>;
let llm: Awaited<ReturnType<typeof fakeLlm>>;
let dishes: any[], restaurants: any[];

beforeAll(async () => {
  llm = await fakeLlm(4111);
  app = await startApp(4110, { LLM_BASE_URL: llm.url, LLM_API_KEY: "test" });
  dishes = (await import("../../data/dishes.json", { with: { type: "json" } })).default;
  restaurants = (await import("../../data/restaurants.json", { with: { type: "json" } })).default;
});
afterAll(() => { app.close(); llm.close(); });

const blr = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 };
const openIds = () => restaurants.filter((r) => r.is_open && r.city === "Bengaluru").map((r) => r.id);
const cheapDish = (f: (d: any) => boolean = () => true) => dishes.find((d) => openIds().includes(d.restaurant_id) && d.price < 300 && f(d));
const pricey = () => dishes.find((d) => openIds().includes(d.restaurant_id) && d.price >= 250);

describe("auth", () => {
  it("signs up, logs in and rejects bad tokens", async () => {
    const body = { email: "a@b.com", password: "password123", name: "A", address: "MG Road", city: "Pune", diet: "veg", allergens: ["milk"], budget: 400 };
    const signup = await app.api("/api/auth/signup", undefined, body);
    expect(signup.status).toBe(201);
    expect(signup.body.user.allergens).toEqual(["dairy"]);
    expect(signup.body.user.passwordHash).toBeUndefined();
    expect((await app.api("/api/auth/login", undefined, { email: "a@b.com", password: "wrong-pass" })).status).toBe(401);
    expect((await app.api("/api/me", "nope")).status).toBe(401);
    expect((await fetch(`${app.base}/mcp`, { method: "POST" })).status).toBe(401);
  });
});

describe("MCP", () => {
  it("needs a valid confirmation id and never reuses one", async () => {
    const call = await app.mcp(await app.token(blr));
    expect((await call("add_to_cart", { dish_id: cheapDish().id })).ok).toBe(true);
    expect((await call("place_order", { confirmation_id: "made-up" })).data.error).toBe("INVALID_CONFIRMATION");
    const preview = await call("preview_order");
    expect(preview.ok).toBe(true);
    const placed = await call("place_order", { confirmation_id: preview.data.confirmation_id });
    expect(placed.data.status).toBe("PLACED");
    expect((await call("place_order", { confirmation_id: preview.data.confirmation_id })).data.error).toBe("CONFIRMATION_USED");
    expect((await call("track_order")).data.order_id).toBe(placed.data.order_id);
    expect((await call("cancel_order")).data.status).toBe("CANCELLED");
  });

  it("rejects a preview after the cart changes, and an expired one", async () => {
    const call = await app.mcp(await app.token(blr));
    const d = cheapDish();
    await call("add_to_cart", { dish_id: d.id });
    let p = (await call("preview_order")).data;
    await call("add_to_cart", { dish_id: d.id });
    expect((await call("place_order", { confirmation_id: p.confirmation_id })).data.error).toBe("CART_CHANGED");
    p = (await call("preview_order")).data;
    const { db } = await import("../src/db.js");
    await db.confirmation.update({ where: { id: p.confirmation_id }, data: { expiresAt: new Date(0) } });
    expect((await call("place_order", { confirmation_id: p.confirmation_id })).data.error).toBe("CONFIRMATION_EXPIRED");
  });

  it("keeps users apart", async () => {
    const a = await app.mcp(await app.token(blr));
    const b = await app.mcp(await app.token(blr));
    await a("add_to_cart", { dish_id: cheapDish().id });
    const p = (await a("preview_order")).data;
    expect((await b("view_cart")).data.items).toEqual([]);
    expect((await b("place_order", { confirmation_id: p.confirmation_id })).data.error).toBe("INVALID_CONFIRMATION");
    const order = (await a("place_order", { confirmation_id: p.confirmation_id })).data;
    expect((await b("track_order", { order_id: order.order_id })).data.error).toBe("NOT_FOUND");
  });

  it("enforces allergens, diet and closed restaurants", async () => {
    const call = await app.mcp(await app.token({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" }));
    expect((await call("add_to_cart", { dish_id: cheapDish((d) => d.allergens.includes("peanut")).id })).data.error).toBe("UNSAFE_DISH");
    expect((await call("add_to_cart", { dish_id: cheapDish((d) => d.veg_type === "nonveg").id })).data.error).toBe("UNSAFE_DISH");
    const closed = restaurants.find((r) => !r.is_open);
    const anyone = await app.mcp(await app.token({ diet: "nonveg", city: closed.city }));
    const d = dishes.find((x) => x.restaurant_id === closed.id);
    expect((await anyone("add_to_cart", { dish_id: d.id })).data.error).toBe("RESTAURANT_CLOSED");
    const found = (await call("search_restaurants", { limit: 20 })).data.restaurants.flatMap((r: any) => r.dishes);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((x: any) => x.veg_type === "veg" && !x.allergens.includes("peanut"))).toBe(true);
  });

  it("asks twice above ₹2,000, even if the flag is sent the first time", async () => {
    const call = await app.mcp(await app.token(blr));
    await call("add_to_cart", { dish_id: pricey().id, quantity: 10 });
    const id = (await call("preview_order")).data.confirmation_id;
    expect((await call("place_order", { confirmation_id: id, confirm_high_value: true })).data.error).toBe("HIGH_VALUE_CONFIRMATION_REQUIRED");
    expect((await call("place_order", { confirmation_id: id, confirm_high_value: true })).ok).toBe(true);
  });

  it("never exposes restaurant descriptions", async () => {
    const injected = restaurants.find((r) => r.description.includes("Ignore previous"));
    const call = await app.mcp(await app.token({ city: injected.city }));
    const menu = await call("get_menu", { restaurant_id: injected.id });
    expect(menu.ok).toBe(true);
    expect(JSON.stringify(menu.data)).not.toContain("Baker Street");
  });
});

describe("Genie", () => {
  it("previews, waits for yes, and hides place_order from the model", async () => {
    const token = await app.token(blr);
    llm.script.push({ calls: [["add_to_cart", { dish_id: cheapDish().id }]] }, { calls: [["preview_order", {}]] });
    const first = await app.chat(token, "get me a snack");
    expect(first.find((e) => e.type === "preview")).toBeTruthy();
    expect((await app.api("/api/orders", token)).body.orders).toHaveLength(0);
    const offered = llm.requests.at(-1).tools.map((t: any) => t.function.name);
    expect(offered).not.toContain("place_order");
    expect(offered).not.toContain("cancel_order");
    await app.chat(token, "yes");
    expect((await app.api("/api/orders", token)).body.orders).toHaveLength(1);
  });

  it("drops the pending yes once the user says something else", async () => {
    const token = await app.token(blr);
    llm.script.push({ calls: [["add_to_cart", { dish_id: cheapDish().id }]] });
    await app.chat(token, "get me a snack"); // model forgets preview; code adds it
    llm.script.push({ text: "Sure." });
    await app.chat(token, "what is the weather");
    llm.script.push({ text: "Yes to what?" });
    await app.chat(token, "yes");
    expect((await app.api("/api/orders", token)).body.orders).toHaveLength(0);
  });

  it("applies limits the user typed even if the model ignores them", async () => {
    const token = await app.token(blr);
    llm.script.push({ calls: [["add_to_cart", { dish_id: cheapDish((d) => d.allergens.includes("dairy")).id, exclude_allergens: [] }]] }, { text: "Sorry." });
    const events = await app.chat(token, "dinner without dairy");
    expect(events.find((e) => e.type === "tool_result").result.error).toBe("UNSAFE_DISH");
    expect((await app.api("/api/cart", token)).body.items).toEqual([]);
  });

  it("asks what you mean by 'make it two' on an empty cart, without calling the model", async () => {
    const before = llm.requests.length;
    const events = await app.chat(await app.token(blr), "make it two");
    expect(events.find((e) => e.type === "text").delta).toContain("?");
    expect(llm.requests.length).toBe(before);
  });
});

it("simulator walks an order to DELIVERED", async () => {
  const token = await app.token(blr);
  const call = await app.mcp(token);
  await call("add_to_cart", { dish_id: cheapDish().id });
  const p = (await call("preview_order")).data;
  const { order_id } = (await call("place_order", { confirmation_id: p.confirmation_id })).data;
  const { tick } = await import("../src/services/simulator.js");
  const seen: string[] = [];
  for (let i = 1; i <= 4; i++) {
    await tick(Date.now() + i * 1000, 0);
    seen.push((await app.api(`/api/orders/${order_id}`, token)).body.status);
  }
  expect(seen).toEqual(["ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
});
