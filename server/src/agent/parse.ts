/** Small deterministic readers of the user's words. Anything safety-related is decided here, not by the model. */
import { ALLERGENS, expandAllergens } from "../lib/rules.js";

const clean = (s: string) => s.toLowerCase().replace(/[.!,]+/g, " ").replace(/\s+/g, " ").trim();

/** Only a message that is nothing but agreement counts. "yes but make it 3" does not. */
export function isYes(text: string): boolean {
  return /^(?:(?:yes|y|yeah|yep|yup|sure|ok|okay|confirm|confirmed|go ahead|do it|haan|ha|haan ji|theek hai)(?: (?:please|confirm|go ahead|place (?:it|the order)|order it|order kar do|kar do))*|place (?:it|the order)(?: please)?|order kar do)$/.test(clean(text));
}

export function isNo(text: string): boolean {
  return /^(?:no|nope|nah|cancel|stop|don'?t|not now|nahi|mat karo)(?: (?:thanks|thank you|it|don'?t))*$/.test(clean(text));
}

export interface Constraints {
  exclude_allergens: string[];
  max_total?: number;
  max_eta_minutes?: number;
}

const WORDS = ["peanuts?", "groundnuts?", "tree[ _]?nuts?", "nuts?", "dairy", "milk", "lactose", "gluten", "wheat", "soy", "soya", "eggs?", "shellfish", "prawns?", "crab"].join("|");

export function parseConstraints(text: string, previous: Constraints = { exclude_allergens: [] }): Constraints {
  const t = text.toLowerCase();
  const found = new Set(previous.exclude_allergens);
  // "no peanuts", "without dairy", "allergic to soy and eggs", "gluten free"
  const lead = new RegExp(`(?:\\bno|without|allergic to|allergy to|avoid)\\s+((?:(?:${WORDS})(?:\\s*(?:,|and|or|&)\\s*)?)+)`, "g");
  const trail = new RegExp(`\\b(${WORDS})(?:[ -]free| allergy)`, "g");
  for (const m of [...t.matchAll(lead), ...t.matchAll(trail)]) {
    for (const w of m[1].match(new RegExp(WORDS, "g")) ?? []) {
      for (const a of expandAllergens([w])) if ((ALLERGENS as readonly string[]).includes(a)) found.add(a);
    }
  }
  const money = t.match(/(?:under|below|within|less than|max|maximum|budget(?: of| is)?|upto|up to)\s*(?:₹|rs\.?|inr)?\s*(\d[\d,]*)(?![\d,]|\s*(?:min|km))/)
    ?? t.match(/(?:₹|rs\.?\s*)?(\d[\d,]*)\s*(?:rupees\s*)?(?:ke andar|se kam)/);
  const eta = t.match(/(?:in|within|under)\s*(\d+)\s*min/);
  return {
    exclude_allergens: [...found],
    max_total: money ? Number(money[1].replace(/,/g, "")) : previous.max_total,
    max_eta_minutes: eta ? Number(eta[1]) : previous.max_eta_minutes,
  };
}

/** "make it two" style messages point at something already in the cart. */
export const refersToCart = (text: string) =>
  /^(?:please )?(?:make (?:it|that) (?:\d+|one|two|three|four|five)|double (?:it|that)|one more|add another(?: one)?|ek aur)(?: please)?$/.test(clean(text));

export const asksToCancel = (text: string) => /\bcancel\b|order cancel/i.test(text);

/** A request with no food, taste or place in it, so there is nothing to choose by. */
export const isVague = (text: string) =>
  /^(?:(?:please|pls|can you|could you) )?(?:(?:(?:get|give|order|send|bring|find)(?: me)?|i want|i'd like|i would like) )?(?:something|anything)(?: (?:nice|good|tasty|yummy|to eat))?(?: for me)?(?: please)?$|^(?:i am|i'm|im) hungry$|^(?:kuch bhi|kuch accha|kuch achha)(?: (?:khila do|mangwa do|order karo))?$/.test(clean(text));