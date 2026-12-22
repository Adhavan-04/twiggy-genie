import type { Dish, Restaurant, User } from "@prisma/client";
import { db } from "../db.js";
import { env } from "../env.js";
import { AppError } from "../lib/errors.js";
import { distanceKm, etaMinutes, istNow, withinHours } from "../lib/geo.js";
import { blockReason } from "../lib/rules.js";
import { safeText } from "../lib/sanitize.js";

export const isOpenNow = (r: Restaurant) => r.isOpen && (!env.enforceOpenHours || withinHours(r.openHours, istNow()));

export const dishFacts = (d: Dish) => ({ vegType: d.vegType, jainFriendly: d.jainFriendly, allergens: JSON.parse(d.allergens) as string[] });

/** Every allergen that applies: the saved profile plus anything said for this request. */
export const userAllergens = (u: User, extra: string[] = []) => [...(JSON.parse(u.allergens) as string[]), ...extra];

export function dishView(u: User, r: Restaurant, d: Dish, extra: string[] = []) {
  const reason = blockReason(dishFacts(d), u.diet, userAllergens(u, extra));
  return {
    dish_id: d.id, name: safeText(d.name), price: d.price, veg_type: d.vegType, jain_friendly: d.jainFriendly,
    spice_level: d.spiceLevel, allergens: JSON.parse(d.allergens) as string[], rating: d.rating,
    eta_minutes: etaMinutes(d.prepMinutes, distanceKm(u.lat, u.lng, r.lat, r.lng)),
    allowed: reason === null, blocked_reason: reason,
  };
}

export const restaurantView = (u: User, r: Restaurant) => ({
  restaurant_id: r.id, name: safeText(r.name), cuisine: r.cuisine, rating: r.rating, price_band: r.priceBand,
  is_open: isOpenNow(r), distance_km: Math.round(distanceKm(u.lat, u.lng, r.lat, r.lng) * 10) / 10,
});

export interface SearchFilters {
  query?: string; cuisine?: string; veg_only?: boolean; max_price?: number; min_rating?: number;
  min_spice?: number; max_eta_minutes?: number; exclude_allergens?: string[]; limit?: number;
}

/** Restaurants in the user's city that are open and have at least one dish safe for this user. */
export async function search(u: User, f: SearchFilters) {
  const restaurants = await db.restaurant.findMany({
    where: {
      city: u.city,
      ...(f.cuisine ? { cuisine: { contains: f.cuisine } } : {}),
      ...(f.min_rating ? { rating: { gte: f.min_rating } } : {}),
    },
    include: { dishes: true },
  });
  const words = (f.query ?? "").toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const results = [];
  for (const r of restaurants) {
    if (!isOpenNow(r)) continue;
    const dishes = r.dishes
      .map((d) => dishView(u, r, d, f.exclude_allergens))
      .filter((d) =>
        d.allowed &&
        (!f.veg_only || d.veg_type === "veg") &&
        (!f.max_price || d.price <= f.max_price) &&
        (!f.min_spice || d.spice_level >= f.min_spice) &&
        (!f.max_eta_minutes || d.eta_minutes <= f.max_eta_minutes) &&
        words.every((w) => d.name.toLowerCase().includes(w)))
      .sort((a, b) => b.rating - a.rating || a.price - b.price);
    // Menus repeat dish names (Regular/Large), so show each name once.
    const seen = new Set<string>();
    const top = dishes.filter((d) => !seen.has(d.name) && seen.add(d.name)).slice(0, 3);
    if (top.length) results.push({ ...restaurantView(u, r), dishes: top });
  }
  results.sort((a, b) => b.rating - a.rating || a.distance_km - b.distance_km);
  return results.slice(0, Math.min(f.limit ?? 5, 20));
}

export async function menu(u: User, restaurantId: string, extra: string[] = []) {
  const r = await db.restaurant.findUnique({ where: { id: restaurantId }, include: { dishes: true } });
  if (!r) throw new AppError("NOT_FOUND", `No restaurant ${restaurantId}.`, 404);
  return { restaurant: restaurantView(u, r), dishes: r.dishes.map((d) => dishView(u, r, d, extra)) };
}

export async function findRestaurants(u: User, name: string) {
  const all = await db.restaurant.findMany({ where: { city: u.city, name: { contains: name } }, take: 5 });
  return all.map((r) => restaurantView(u, r));
}
