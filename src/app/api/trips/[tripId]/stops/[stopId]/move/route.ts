import { moveStopSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { keyAt, routeTransaction, stopRef } from "@/lib/server/trips";

/** Move a stop to a new position. The new order and all affected legs commit together. */
export const POST = route(async ({ user, params, body }) => {
  const { toIndex } = parse(moveStopSchema, body);
  return routeTransaction(params.tripId, user, async ({ tx, db, stops }) => {
    const current = stops.find((s) => s.id === params.stopId);
    if (!current) throw new HttpError(404, "This stop was removed by someone else");
    const others = stops.filter((s) => s.id !== current.id);
    const index = Math.min(toIndex, others.length);
    if (stops.indexOf(current) === index) return { newStops: stops, result: { ok: true } };
    const order = keyAt(others, index);
    tx.update(stopRef(db, params.tripId, current.id), { order, version: (current.version ?? 1) + 1, updatedAt: Date.now(), updatedBy: user.uid });
    const moved = { ...current, order, version: current.version + 1 };
    return { newStops: [...others, moved], result: { ok: true }, activity: `moved ${current.name} to position ${index + 1}` };
  });
});
