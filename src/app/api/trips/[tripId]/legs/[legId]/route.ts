import { adminDb } from "@/lib/firebase/admin";
import { updateLegSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { legRef, loadTrip, logActivity, requireOpen, stopRef } from "@/lib/server/trips";
import type { LegDoc, StopDoc } from "@/lib/types";

const MODE_LABEL: Record<string, string> = { car: "car/cab", bus: "bus", train: "train", flight: "flight", bike: "bike", walk: "walking", ferry: "ferry", other: "other" };

/** Change one leg's travel mode or notes. Versioned (409 with the latest on a conflicting edit); only that leg is touched. */
export const PATCH = route(async ({ user, params, body }) => {
  const input = parse(updateLegSchema, body);
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    requireOpen(ctx);
    const ref = legRef(db, params.tripId, params.legId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(409, "The route changed while you were editing. Please try again.");
    const leg = { ...(snap.data() as LegDoc), id: snap.id };
    if (leg.version !== input.baseVersion) throw new HttpError(409, "Someone else changed this journey while you were editing", { latest: leg });
    const [from, to] = await Promise.all([tx.get(stopRef(db, params.tripId, leg.fromId)), tx.get(stopRef(db, params.tripId, leg.toId))]);
    const version = leg.version + 1;
    tx.update(ref, { ...(input.mode ? { mode: input.mode } : {}), ...(input.notes !== undefined ? { notes: input.notes } : {}), version, updatedAt: Date.now(), updatedBy: user.uid });
    if (input.mode && input.mode !== leg.mode) {
      const a = (from.data() as StopDoc | undefined)?.name ?? "?";
      const b = (to.data() as StopDoc | undefined)?.name ?? "?";
      logActivity(tx, db, params.tripId, ctx.me.displayName, `changed ${a} → ${b} to ${MODE_LABEL[input.mode]}`);
    }
    return { version };
  });
});
