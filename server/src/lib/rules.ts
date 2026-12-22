/** Pure food-safety rules. No database, no LLM: easy to test and impossible to prompt around. */
export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export const HIGH_VALUE_LIMIT = 2000;

const ALIASES: Record<string, string> = {
  peanuts: "peanut", groundnut: "peanut", groundnuts: "peanut",
  nut: "tree_nut", nuts: "tree_nut", "tree nut": "tree_nut", "tree nuts": "tree_nut", tree_nuts: "tree_nut",
  cashew: "tree_nut", almond: "tree_nut",
  milk: "dairy", lactose: "dairy", wheat: "gluten", soya: "soy", eggs: "egg",
  prawn: "shellfish", prawns: "shellfish", crab: "shellfish",
};

export function normaliseAllergen(raw: string): string {
  const k = raw.trim().toLowerCase();
  return ALIASES[k] ?? k;
}

/** "nuts" is ambiguous, so it blocks both kinds. */
export function expandAllergens(list: string[]): string[] {
  const out = new Set<string>();
  for (const raw of list) {
    out.add(normaliseAllergen(raw));
    if (/^nuts?$/i.test(raw.trim())) out.add("peanut");
  }
  return [...out];
}

export interface DishFacts {
  vegType: string;
  jainFriendly: boolean;
  allergens: string[];
}

/** Returns why this dish must not be ordered, or null if it is safe. */
export function blockReason(dish: DishFacts, diet: string, allergens: string[]): string | null {
  const hit = dish.allergens.filter((a) => expandAllergens(allergens).includes(a));
  if (hit.length) return `contains ${hit.join(", ")}`;
  if (diet === "veg" && dish.vegType !== "veg") return "not vegetarian";
  if (diet === "jain" && !(dish.vegType === "veg" && dish.jainFriendly)) return "not Jain";
  if (diet === "eggetarian" && dish.vegType === "nonveg") return "not eggetarian";
  return null;
}
