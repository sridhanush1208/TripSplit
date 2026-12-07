import { addStopSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { keyAt, newId, routeTransaction, stopRef } from "@/lib/server/trips";
import type { StopDoc } from "@/lib/types";

/** Insert a stop anywhere: after `afterStopId`, or at the start when null. */
export const POST = route(async ({ user, params, body }) => {
  const input = parse(addStopSchema, body);
  return routeTransaction(params.tripId, user, async ({ tx, db, stops }) => {
    let index = 0;
    if (input.afterStopId) {
      const i = stops.findIndex((s) => s.id === input.afterStopId);
      if (i < 0) throw new HttpError(409, "The route changed while you were editing. Please try again.");
      index = i + 1;
    }
    const id = newId();
    const stop: StopDoc = {
      id,
      name: input.name,
      order: keyAt(stops, index),
      lat: input.lat ?? null,
      lng: input.lng ?? null,
      arrivalAt: input.arrivalAt ?? null,
      departureAt: input.departureAt ?? null,
      notes: input.notes ?? "",
      version: 1,
      updatedAt: Date.now(),
      updatedBy: user.uid,
    };
    const { id: _omit, ...data } = stop;
    void _omit;
    tx.set(stopRef(db, params.tripId, id), data);
    const newStops = [...stops, stop];
    const prev = stops[index - 1]?.name;
    const next = stops[index]?.name;
    const where = prev && next ? `between ${prev} and ${next}` : prev ? `after ${prev}` : next ? `before ${next}` : "";
    return { newStops, result: { stopId: id }, activity: `added stop ${input.name} ${where}`.trim() };
  });
});
