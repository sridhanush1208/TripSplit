import { adminDb } from "@/lib/firebase/admin";
import { updateTripSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { loadTrip, logActivity, requireAdmin, tripRef } from "@/lib/server/trips";

/** Admin-only trip settings: name, dates, budget, status (close / reopen). Currency is locked once expenses exist. */
export const PATCH = route(async ({ user, params, body }) => {
  const input = parse(updateTripSchema, body);
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    requireAdmin(ctx);
    if (input.baseCurrency && input.baseCurrency !== ctx.trip.baseCurrency) {
      const anyExpense = await tx.get(tripRef(db, ctx.trip.id).collection("expenses").limit(1));
      if (!anyExpense.empty) throw new HttpError(409, "Currency can't change after expenses were added");
    }
    const start = input.startDate ?? ctx.trip.startDate;
    const end = input.endDate ?? ctx.trip.endDate;
    if (end < start) throw new HttpError(400, "End date must be on or after the start date");
    const update: Record<string, unknown> = { ...input, version: ctx.trip.version + 1 };
    if (input.status === "closed" && ctx.trip.status !== "closed") {
      update.closedAt = Date.now();
      logActivity(tx, db, ctx.trip.id, ctx.me.displayName, "closed the trip and generated the final settlement");
    } else if (input.status === "active" && ctx.trip.status === "closed") {
      update.closedAt = null;
      logActivity(tx, db, ctx.trip.id, ctx.me.displayName, "reopened the trip");
    } else if (input.name || input.startDate || input.endDate || input.budgetMinor !== undefined) {
      logActivity(tx, db, ctx.trip.id, ctx.me.displayName, "updated trip settings");
    }
    tx.update(tripRef(db, ctx.trip.id), update);
  });
  return { ok: true };
});
