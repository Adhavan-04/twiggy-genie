import bcrypt from "bcryptjs";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "../db.js";
import { AppError } from "../lib/errors.js";
import { CITIES, CITY_CENTRES } from "../lib/geo.js";
import { DIETS, expandAllergens } from "../lib/rules.js";

export const profileSchema = z.object({
  name: z.string().min(1).max(60),
  address: z.string().min(1).max(200),
  city: z.enum(CITIES as [string, ...string[]]),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.enum(DIETS),
  allergens: z.array(z.string().max(30)).max(20),
  budget: z.number().int().positive().max(100000),
});
export type Profile = z.infer<typeof profileSchema>;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export async function issueToken(userId: string): Promise<string> {
  const token = "twg_" + randomBytes(24).toString("base64url");
  await db.token.create({ data: { hash: sha(token), userId, expiresAt: new Date(Date.now() + 30 * 86400e3) } });
  return token;
}

export async function createUser(email: string, password: string, p: Profile) {
  email = email.toLowerCase();
  if (await db.user.findUnique({ where: { email } })) throw new AppError("EMAIL_TAKEN", "That email is already registered.", 409);
  const [lat, lng] = CITY_CENTRES[p.city];
  return db.user.create({
    data: {
      ...p, email, lat: p.lat ?? lat, lng: p.lng ?? lng,
      allergens: JSON.stringify(expandAllergens(p.allergens)),
      passwordHash: await bcrypt.hash(password, 10),
    },
  });
}

export async function login(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) throw new AppError("BAD_LOGIN", "Wrong email or password.", 401);
  return user;
}

export async function userFromToken(header: string | undefined) {
  const raw = header?.match(/^Bearer (.+)$/i)?.[1];
  const token = raw ? await db.token.findUnique({ where: { hash: sha(raw) } }) : null;
  const user = token && token.expiresAt > new Date() ? await db.user.findUnique({ where: { id: token.userId } }) : null;
  if (!user) throw new AppError("UNAUTHORIZED", "Missing or invalid bearer token.", 401);
  return user;
}

export async function updateProfile(userId: string, p: Profile) {
  const [lat, lng] = CITY_CENTRES[p.city];
  return db.user.update({
    where: { id: userId },
    data: { ...p, lat: p.lat ?? lat, lng: p.lng ?? lng, allergens: JSON.stringify(expandAllergens(p.allergens)) },
  });
}

export const publicUser = (u: Awaited<ReturnType<typeof userFromToken>>) => {
  const { passwordHash, allergens, ...rest } = u;
  return { ...rest, allergens: JSON.parse(allergens) as string[] };
};
