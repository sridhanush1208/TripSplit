import type { Leg, TravelMode } from "./types";

export const DEFAULT_MODE: TravelMode = "car";

export function legId(fromId: string, toId: string): string {
  return `${fromId}__${toId}`;
}

export interface LegChanges {
  create: Leg[];
  remove: string[];
}

/**
 * Given the stop order before and after an edit, work out which legs to create and delete so
 * that there is exactly one leg per pair of consecutive stops.
 * New legs inherit the mode of the leg that used to leave the same "from" stop (so inserting
 * Ajmer between Jaipur and Pushkar gives Jaipur→Ajmer and Ajmer→Pushkar the old cab mode).
 */
export function reconcileLegs(oldOrder: string[], newOrder: string[], legs: Record<string, Leg>): LegChanges {
  const wanted = new Set<string>();
  const create: Leg[] = [];
  const outgoing = new Map<string, Leg>();
  const incoming = new Map<string, Leg>();
  for (const l of Object.values(legs)) {
    outgoing.set(l.fromId, l);
    incoming.set(l.toId, l);
  }
  for (let i = 0; i < newOrder.length - 1; i++) {
    const from = newOrder[i];
    const to = newOrder[i + 1];
    const id = legId(from, to);
    wanted.add(id);
    if (legs[id]) continue;
    const inherited = outgoing.get(from) ?? incoming.get(to) ?? outgoingFromPrevious(oldOrder, from, legs);
    create.push({ id, fromId: from, toId: to, mode: inherited?.mode ?? DEFAULT_MODE, notes: "" });
  }
  const remove = Object.keys(legs).filter((id) => !wanted.has(id));
  return { create, remove };
}

function outgoingFromPrevious(oldOrder: string[], stopId: string, legs: Record<string, Leg>): Leg | undefined {
  const idx = oldOrder.indexOf(stopId);
  if (idx > 0) return legs[legId(oldOrder[idx - 1], stopId)];
  return undefined;
}

const R = 6371;
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Rough door-to-door estimate: straight-line distance × road factor ÷ typical speed. */
const MODE_SPEED_KMH: Record<TravelMode, number> = { car: 55, bus: 40, train: 60, flight: 600, bike: 40, walk: 4.5, ferry: 25, other: 40 };
const ROAD_FACTOR: Record<TravelMode, number> = { car: 1.3, bus: 1.35, train: 1.25, flight: 1, bike: 1.3, walk: 1.25, ferry: 1.1, other: 1.3 };

export function estimateLeg(mode: TravelMode, km: number): { km: number; minutes: number } {
  const dist = km * ROAD_FACTOR[mode];
  const overhead = mode === "flight" ? 120 : 0; // airport time
  return { km: Math.round(dist), minutes: Math.round((dist / MODE_SPEED_KMH[mode]) * 60 + overhead) };
}

/**
 * Estimated door-to-door distance of a route: the sum of each leg's estimate for its travel mode
 * (car when unknown). Legs with a stop that has no map pin are skipped.
 */
export function routeDistanceKm(stops: { id: string; lat?: number | null; lng?: number | null }[], modeOf: (fromId: string, toId: string) => TravelMode | undefined): number {
  let km = 0;
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) continue;
    km += estimateLeg(modeOf(a.id, b.id) ?? DEFAULT_MODE, haversineKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng })).km;
  }
  return km;
}
