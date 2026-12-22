import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { db } from "./db.js";

const read = (p: string) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");

/** Creates tables and loads the dataset. Safe to run on every start. */
export async function seed() {
  for (const sql of read("../prisma/init.sql").split(";\n").map((s) => s.trim()).filter(Boolean)) {
    await db.$executeRawUnsafe(sql);
  }
  if ((await db.dish.count()) === 3000) return;
  const restaurants = JSON.parse(read("../../data/restaurants.json"));
  const dishes = JSON.parse(read("../../data/dishes.json"));
  await db.dish.deleteMany();
  await db.restaurant.deleteMany();
  await db.restaurant.createMany({
    data: restaurants.map((r: any) => ({
      id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, description: r.description, lat: r.lat, lng: r.lng,
      rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
    })),
  });
  for (let i = 0; i < dishes.length; i += 500) {
    await db.dish.createMany({
      data: dishes.slice(i, i + 500).map((d: any) => ({
        id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type, jainFriendly: d.jain_friendly,
        spiceLevel: d.spice_level, allergens: JSON.stringify(d.allergens), price: d.price,
        prepMinutes: d.prep_minutes, rating: d.rating,
      })),
    });
  }
  console.log(`Seeded ${restaurants.length} restaurants and ${dishes.length} dishes.`);
}
