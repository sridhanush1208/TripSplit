import { adminDb } from "@/lib/firebase/admin";
import { formatMoney } from "@/domain/money";
import { updateExpenseSchema } from "@/lib/schemas";
import { HttpError, parse, requireBaseVersion, route } from "@/lib/server/http";
import { buildExpense, bumpLedger, expenseRef, loadTrip, logActivity, readMembers, requireOpen } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";
import { FieldValue } from "firebase-admin/firestore";

/**
 * Edit an expense. Optimistic concurrency: the client sends the version it started from; if someone saved
 * in between, 409 with the latest version so the form can show both. Shares are recomputed and saved,
 * and the ledger revision advances in the same transaction. Settle-up payments can't be edited.
 */
export const PATCH = route(async ({ user, params, body }) => {
  const input = parse(updateExpenseSchema, body);
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    requireOpen(ctx);
    const ref = expenseRef(db, params.tripId, params.expenseId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, "This expense was deleted by someone else");
    const current = { ...(snap.data() as ExpenseDoc), id: snap.id };
    if (current.kind === "settlement") throw new HttpError(400, "Settlement payments can't be edited, delete and record again");
    if (current.version !== input.baseVersion) {
      throw new HttpError(409, "Someone else saved this expense while you were editing", { latest: current });
    }
    const members = await readMembers(tx, db, params.tripId);
    const built = buildExpense(input, members, ctx, current.overrideIds ?? []);
    const version = current.version + 1;
    tx.update(ref, {
      title: input.title,
      amountMinor: input.amountMinor,
      category: input.category,
      occurredAt: input.occurredAt,
      paidBy: input.paidBy,
      splitType: input.splitType,
      exactMinor: input.splitType === "exact" ? input.exactMinor : FieldValue.delete(),
      shares: input.splitType === "shares" ? input.shares : FieldValue.delete(),
      percentBp: input.splitType === "percent" ? input.percentBp : FieldValue.delete(),
      isFixedCost: input.isFixedCost ?? false,
      stopId: input.stopId ?? null,
      ...built,
      updatedAt: Date.now(),
      updatedBy: user.uid,
      version,
    });
    bumpLedger(tx, db, params.tripId);
    logActivity(tx, db, params.tripId, ctx.me.displayName, `edited “${input.title}” (${formatMoney(input.amountMinor, ctx.trip.baseCurrency)})`);
    return { version };
  });
});

/**
 * Delete an expense or undo a settle-up payment. `?baseVersion=N` must match the saved version, so a
 * stale screen can't delete newer edits. Allowed for whoever added or paid it, or an Admin.
 */
export const DELETE = route(async ({ req, user, params }) => {
  const baseVersion = requireBaseVersion(req);
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    const ref = expenseRef(db, params.tripId, params.expenseId);
    const snap = await tx.get(ref);
    if (!snap.exists) return;
    const e = snap.data() as ExpenseDoc;
    if (e.kind !== "settlement") requireOpen(ctx);
    if (e.version !== baseVersion) {
      throw new HttpError(409, "Someone changed this after you opened it. Check the latest version before deleting.", { latest: { ...e, id: snap.id } });
    }
    if (!ctx.isAdmin && e.createdBy !== user.uid && e.paidBy !== ctx.me.id) {
      throw new HttpError(403, "Only the person who added or paid this, or an Admin, can delete it");
    }
    tx.delete(ref);
    bumpLedger(tx, db, params.tripId);
    logActivity(tx, db, params.tripId, ctx.me.displayName, e.kind === "settlement" ? "removed a settlement payment" : `deleted “${e.title}”`);
  });
  return { ok: true };
});
