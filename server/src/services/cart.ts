import type { User } from "@prisma/client";
import { db } from "../db.js";
import { AppError } from "../lib/errors.js";
import { distanceKm, etaMinutes } from "../lib/geo.js";
import { blockReason, HIGH_VALUE_LIMIT } from "../lib/rules.js";
import { safeText } from "../lib/sanitize.js";
import { dishFacts, isOpenNow, userAllergens } from "./catalog.js";

export const MAX_QUANTITY = 50;

export async function cartRows(userId: string) {
  const items = await db.cartItem.findMany({ where: { userId }, orderBy: { dishId: "asc" } });
  const dishes = await db.dish.findMany({ where: { id: { in: items.map((i) => i.dishId) } }, include: { restaurant: true } });
  return items.map((i) => ({ quantity: i.quantity, dish: dishes.find((d) => d.id === i.dishId)! }));
}

export async function viewCart(u: User) {
  const rows = await cartRows(u.id);
  const r = rows[0]?.dish.restaurant;
  const total = rows.reduce((s, x) => s + x.dish.price * x.quantity, 0);
  return {
    restaurant_id: r?.id ?? null,
    restaurant_name: r ? safeText(r.name) : null,
    items: rows.map((x) => ({
      dish_id: x.dish.id, name: safeText(x.dish.name), price: x.dish.price, quantity: x.quantity,
      line_total: x.dish.price * x.quantity,
    })),
    total,
    eta_minutes: r ? etaMinutes(Math.max(...rows.map((x) => x.dish.prepMinutes)), distanceKm(u.lat, u.lng, r.lat, r.lng)) : null,
    budget: u.budget,
    over_budget: total > u.budget,
    above_high_value_limit: total > HIGH_VALUE_LIMIT,
  };
}

export interface AddInput {
  dish_id: string;
  quantity?: number;
  mode?: "add" | "set"; // "set" with quantity 0 removes the dish
  replace_cart?: boolean;
  exclude_allergens?: string[];
  max_total?: number;
}

export async function addToCart(u: User, input: AddInput) {
  const { dish_id, mode = "add", replace_cart = false } = input;
  const quantity = input.quantity ?? 1;
  const rows = await cartRows(u.id);
  const current = rows.find((x) => x.dish.id === dish_id)?.quantity ?? 0;
  const next = mode === "set" ? quantity : current + quantity;

  if (next === 0) {
    await db.cartItem.deleteMany({ where: { userId: u.id, dishId: dish_id } });
    return viewCart(u);
  }
  if (next < 0 || next > MAX_QUANTITY) throw new AppError("BAD_QUANTITY", `Quantity must be 0 to ${MAX_QUANTITY}.`);

  const dish = await db.dish.findUnique({ where: { id: dish_id }, include: { restaurant: true } });
  if (!dish) throw new AppError("NOT_FOUND", `No dish ${dish_id}.`, 404);
  const reason = blockReason(dishFacts(dish), u.diet, userAllergens(u, input.exclude_allergens));
  if (reason) throw new AppError("UNSAFE_DISH", `Not added: ${safeText(dish.name)} ${reason}.`);
  if (!isOpenNow(dish.restaurant)) throw new AppError("RESTAURANT_CLOSED", `${safeText(dish.restaurant.name)} is closed.`);
  if (dish.restaurant.city !== u.city) throw new AppError("WRONG_CITY", `That restaurant does not deliver to ${u.city}.`);

  const others = rows.filter((x) => x.dish.id !== dish_id);
  const otherRestaurant = others.some((x) => x.dish.restaurantId !== dish.restaurantId);
  if (otherRestaurant && !replace_cart)
    throw new AppError("DIFFERENT_RESTAURANT", "The cart has items from another restaurant. Pass replace_cart=true to start over.");

  const total = (otherRestaurant ? 0 : others.reduce((s, x) => s + x.dish.price * x.quantity, 0)) + dish.price * next;
  if (input.max_total && total > input.max_total)
    throw new AppError("OVER_LIMIT", `Not added: total would be ₹${total}, above your ₹${input.max_total} limit.`);

  if (otherRestaurant) await db.cartItem.deleteMany({ where: { userId: u.id } });
  await db.cartItem.upsert({
    where: { userId_dishId: { userId: u.id, dishId: dish_id } },
    create: { userId: u.id, dishId: dish_id, quantity: next },
    update: { quantity: next },
  });
  return viewCart(u);
}

export const clearCart = (userId: string) => db.cartItem.deleteMany({ where: { userId } });
