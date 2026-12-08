import { updateStopSchema } from "@/lib/schemas";
import { HttpError, parse, requireBaseVersion, route } from "@/lib/server/http";
import { routeTransaction, stopRef } from "@/lib/server/trips";

/** Edit a stop (name, place, arrival/departure, notes). Versioned: a conflicting edit gets 409 with the latest saved stop. */
export const PATCH = route(async ({ user, params, body }) => {
  const input = parse(updateStopSchema, body);
  return routeTransaction(params.tripId, user, async ({ tx, db, stops }) => {
    const current = stops.find((s) => s.id === params.stopId);
    if (!current) throw new HttpError(404, "This stop was removed by someone else");
    if (current.version !== input.baseVersion) {
      throw new HttpError(409, "Someone else changed this stop while you were editing", { latest: current });
    }
    const { baseVersion: _b, ...fields } = input;
    void _b;
    const arrival = fields.arrivalAt !== undefined ? fields.arrivalAt : current.arrivalAt;
    const departure = fields.departureAt !== undefined ? fields.departureAt : current.departureAt;
    if (arrival != null && departure != null && departure < arrival) throw new HttpError(400, "Departure must be after arrival");
    const updated = { ...current, ...fields, version: current.version + 1, updatedAt: Date.now(), updatedBy: user.uid };
    tx.update(stopRef(db, params.tripId, params.stopId), { ...fields, version: updated.version, updatedAt: updated.updatedAt, updatedBy: user.uid });
    return {
      newStops: stops.map((s) => (s.id === current.id ? updated : s)),
      result: { version: updated.version },
      activity: `edited stop ${updated.name}`,
    };
  });
});

/**
 * Remove a stop. `?baseVersion=N` must match the saved version. The stop order and the legs around it are
 * rebuilt in the same transaction (the neighbours get a new leg), so the route is never half-updated.
 */
export const DELETE = route(async ({ req, user, params }) => {
  const baseVersion = requireBaseVersion(req);
  return routeTransaction(params.tripId, user, async ({ tx, db, stops }) => {
    const current = stops.find((s) => s.id === params.stopId);
    if (!current) return { newStops: stops, result: { ok: true } };
    if (current.version !== baseVersion) {
      throw new HttpError(409, "Someone changed this stop after you opened it. Check it before removing.", { latest: current });
    }
    if (stops.length <= 2) throw new HttpError(409, "A route needs at least an origin and a destination");
    tx.delete(stopRef(db, params.tripId, params.stopId));
    return { newStops: stops.filter((s) => s.id !== current.id), result: { ok: true }, activity: `removed stop ${current.name}` };
  });
});
