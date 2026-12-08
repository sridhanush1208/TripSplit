import { moveStopSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { keyAt, routeTransaction, stopRef } from "@/lib/server/trips";

/** Move a stop to a new position. The new order and all affected legs commit together. */
export const POST = route(async ({ user, params, body }) => {
  const { afterStopId } = parse(moveStopSchema, body);
  return routeTransaction(params.tripId, user, async ({ tx, db, stops }) => {
    const current = stops.find((s) => s.id === params.stopId);
    if (!current) throw new HttpError(404, "This stop was removed by someone else");
    if (afterStopId === current.id) throw new HttpError(400, "A stop can't be placed after itself");
    const others = stops.filter((s) => s.id !== current.id);
    const anchor = afterStopId == null ? -1 : others.findIndex((s) => s.id === afterStopId);
    if (afterStopId != null && anchor === -1) throw new HttpError(409, "The route changed while you were dragging (that stop was removed). Try again.");
    const index = anchor + 1;
    if (stops.indexOf(current) === index) return { newStops: stops, result: { ok: true } };
    const order = keyAt(others, index);
    tx.update(stopRef(db, params.tripId, current.id), { order, version: (current.version ?? 1) + 1, updatedAt: Date.now(), updatedBy: user.uid });
    const moved = { ...current, order, version: current.version + 1 };
    return { newStops: [...others, moved], result: { ok: true }, activity: `moved ${current.name} to position ${index + 1}` };
  });
});
