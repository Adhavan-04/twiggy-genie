const SPEED_KMPH = 22; // typical city two-wheeler speed

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(bLat - aLat) / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

export const etaMinutes = (prep: number, km: number) => Math.ceil(prep + (km / SPEED_KMPH) * 60);

export const istNow = (now = new Date()) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }).format(now);

/** "18:00-02:00" wraps past midnight. */
export function withinHours(openHours: string, hhmm: string): boolean {
  const [from, to] = openHours.split("-");
  return from <= to ? hhmm >= from && hhmm < to : hhmm >= from || hhmm < to;
}

export const CITY_CENTRES: Record<string, [number, number]> = {
  Bengaluru: [12.9716, 77.5946], Mumbai: [19.076, 72.8777], Delhi: [28.6139, 77.209],
  Hyderabad: [17.385, 78.4867], Chennai: [13.0827, 80.2707], Pune: [18.5204, 73.8567],
};
export const CITIES = Object.keys(CITY_CENTRES);
