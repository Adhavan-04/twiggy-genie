import { PrismaClient } from "@prisma/client";
import { PrismaLibSQL } from "@prisma/adapter-libsql";
import { env } from "./env.js";

export const db = new PrismaClient({
  adapter: new PrismaLibSQL({ url: env.databaseUrl, authToken: env.databaseToken }),
});
