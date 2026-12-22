import { db } from "../db.js";
import { env } from "../env.js";
import { orderEvents } from "./events.js";
import { orderView, STATUSES } from "./orders.js";

/** Moves each live order one status forward. State lives in the DB, so restarts resume. */
export async function tick(now = Date.now(), stepMs = env.simStepSeconds * 1000) {
  const due = await db.order.findMany({
    where: { status: { in: STATUSES.slice(0, -1) as unknown as string[] }, updatedAt: { lte: new Date(now - stepMs) } },
    include: { items: true },
  });
  for (const o of due) {
    const status = STATUSES[STATUSES.indexOf(o.status as (typeof STATUSES)[number]) + 1];
    // Conditional update: a cancel that happened a moment ago must win.
    const res = await db.order.updateMany({ where: { id: o.id, status: o.status }, data: { status, updatedAt: new Date(now) } });
    if (res.count) orderEvents.emit(o.userId, orderView({ ...o, status }));
  }
}

export function startSimulator() {
  const timer = setInterval(() => tick().catch((e) => console.error("simulator", e)), 2000);
  timer.unref();
  return () => clearInterval(timer);
}
