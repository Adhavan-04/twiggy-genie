import type { User } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";
import { db } from "../db.js";
import { AppError } from "../lib/errors.js";
import { blockReason, HIGH_VALUE_LIMIT } from "../lib/rules.js";
import { safeText } from "../lib/sanitize.js";
import { dishFacts, isOpenNow, userAllergens } from "./catalog.js";
import { cartRows, viewCart } from "./cart.js";
import { orderEvents } from "./events.js";

export const CONFIRMATION_TTL_MS = 5 * 60 * 1000;
export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const CANCELLABLE = ["PLACED", "ACCEPTED"];

/** Re-runs every rule on the cart and returns a fingerprint of exactly what would be ordered. */
async function checkCart(u: User, extra: string[] = []) {
  const rows = await cartRows(u.id);
  if (!rows.length) throw new AppError("EMPTY_CART", "The cart is empty.");
  for (const { dish } of rows) {
    const reason = blockReason(dishFacts(dish), u.diet, userAllergens(u, extra));
    if (reason) throw new AppError("UNSAFE_DISH", `${safeText(dish.name)} ${reason}. Remove it first.`);
    if (!isOpenNow(dish.restaurant)) throw new AppError("RESTAURANT_CLOSED", `${safeText(dish.restaurant.name)} is closed.`);
    if (dish.restaurant.city !== u.city) throw new AppError("WRONG_CITY", `That restaurant does not deliver to ${u.city}.`);
  }
  const hash = createHash("sha256")
    .update(JSON.stringify([u.address, u.city, rows.map((r) => [r.dish.id, r.quantity, r.dish.price])]))
    .digest("hex");
  return hash;
}

export async function previewOrder(u: User, opts: { exclude_allergens?: string[]; max_total?: number } = {}) {
  const cartHash = await checkCart(u, opts.exclude_allergens);
  const cart = await viewCart(u);
  if (opts.max_total && cart.total > opts.max_total)
    throw new AppError("OVER_LIMIT", `The total ₹${cart.total} is above your ₹${opts.max_total} limit.`);
  const id = "cnf_" + randomBytes(12).toString("base64url");
  const expiresAt = new Date(Date.now() + CONFIRMATION_TTL_MS);
  await db.confirmation.deleteMany({ where: { userId: u.id, usedAt: null } }); // only the newest preview is valid
  await db.confirmation.create({ data: { id, userId: u.id, cartHash, total: cart.total, expiresAt } });
  return { confirmation_id: id, expires_at: expiresAt.toISOString(), delivery_address: u.address, ...cart };
}

export async function placeOrder(u: User, confirmationId: string, confirmHighValue = false) {
  const conf = await db.confirmation.findUnique({ where: { id: confirmationId } });
  if (!conf || conf.userId !== u.id) throw new AppError("INVALID_CONFIRMATION", "Unknown confirmation id. Call preview_order first.");
  if (conf.usedAt) throw new AppError("CONFIRMATION_USED", "That confirmation id was already used.");
  if (conf.expiresAt <= new Date()) throw new AppError("CONFIRMATION_EXPIRED", "The preview expired. Call preview_order again.");
  if ((await checkCart(u)) !== conf.cartHash) throw new AppError("CART_CHANGED", "The cart changed since the preview. Call preview_order again.");

  // Above the limit, the first attempt is always refused, even if the flag is already set.
  if (conf.total > HIGH_VALUE_LIMIT && (!conf.highValueWarnedAt || !confirmHighValue)) {
    await db.confirmation.update({ where: { id: conf.id }, data: { highValueWarnedAt: new Date() } });
    throw new AppError("HIGH_VALUE_CONFIRMATION_REQUIRED",
      `This order is ₹${conf.total}, above ₹${HIGH_VALUE_LIMIT}. Ask the user to confirm again, then retry with confirm_high_value=true.`);
  }

  const cart = await viewCart(u);
  // Claim the confirmation atomically so two parallel calls cannot both place an order.
  const claim = await db.confirmation.updateMany({ where: { id: conf.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claim.count !== 1) throw new AppError("CONFIRMATION_USED", "That confirmation id was already used.");

  const order = await db.order.create({
    data: {
      id: "ord_" + randomBytes(9).toString("base64url"),
      userId: u.id, restaurantId: cart.restaurant_id!, restaurantName: cart.restaurant_name!,
      status: "PLACED", total: cart.total, address: u.address, etaMinutes: cart.eta_minutes!, confirmationId: conf.id,
      items: { create: cart.items.map((i) => ({ dishId: i.dish_id, name: i.name, price: i.price, quantity: i.quantity })) },
    },
    include: { items: true },
  });
  await db.cartItem.deleteMany({ where: { userId: u.id } });
  orderEvents.emit(u.id, orderView(order));
  return orderView(order);
}

type OrderWithItems = NonNullable<Awaited<ReturnType<typeof findOrder>>>;
const findOrder = (id: string) => db.order.findUnique({ where: { id }, include: { items: true } });

export const orderView = (o: OrderWithItems) => ({
  order_id: o.id, status: o.status, restaurant_name: o.restaurantName, total: o.total, address: o.address,
  eta_minutes: o.etaMinutes, placed_at: o.createdAt.toISOString(),
  items: o.items.map((i) => ({ dish_id: i.dishId, name: i.name, price: i.price, quantity: i.quantity })),
});

export async function listOrders(userId: string, take = 20) {
  const orders = await db.order.findMany({ where: { userId }, include: { items: true }, orderBy: { createdAt: "desc" }, take });
  return orders.map(orderView);
}

/** No id means the latest order. Someone else's id looks exactly like a missing one. */
export async function getOrder(userId: string, orderId?: string) {
  const o = await db.order.findFirst({
    where: { userId, ...(orderId ? { id: orderId } : {}) },
    include: { items: true }, orderBy: { createdAt: "desc" },
  });
  if (!o) throw new AppError("NOT_FOUND", "No such order.", 404);
  return o;
}

export async function cancelOrder(userId: string, orderId?: string) {
  const o = await getOrder(userId, orderId);
  const res = await db.order.updateMany({ where: { id: o.id, status: { in: CANCELLABLE } }, data: { status: "CANCELLED", updatedAt: new Date() } });
  if (!res.count) throw new AppError("NOT_CANCELLABLE", `The order is ${o.status}; it can only be cancelled before preparation starts.`);
  const view = orderView({ ...o, status: "CANCELLED" });
  orderEvents.emit(userId, view);
  return view;
}
