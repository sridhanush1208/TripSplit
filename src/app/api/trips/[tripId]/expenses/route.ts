import { createHash } from "node:crypto";
import { adminDb } from "@/lib/firebase/admin";
import { formatMoney } from "@/domain/money";
import { createExpenseSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { buildExpense, bumpLedger, expenseRef, loadTrip, logActivity, readMembers, requireOpen } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";

/**
 * Add an expense. Idempotent per draft: the form makes one `requestId` when it opens, and the expense id is
 * derived from (trip, user, requestId). If a save succeeds but the response is lost, retrying the same draft
 * returns the expense already saved instead of charging everyone twice.
 */
export const POST = route(async ({ user, params, body }) => {
  const input = parse(createExpenseSchema, body);
  const db = adminDb();
  const id = `exp_${createHash("sha256").update(`${params.tripId}|${user.uid}|${input.requestId}`).digest("hex").slice(0, 32)}`;
  const ref = expenseRef(db, params.tripId, id);
  return db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    const existing = await tx.get(ref);
    if (existing.exists) {
      const e = existing.data() as ExpenseDoc;
      const same =
        e.title === input.title &&
        e.amountMinor === input.amountMinor &&
        e.paidBy === input.paidBy &&
        e.occurredAt === input.occurredAt &&
        e.splitType === input.splitType &&
        [...e.participants].sort().join() === [...input.participants].sort().join();
      if (!same) throw new HttpError(409, "This expense was already saved (your connection may have dropped). Open it from the list to change it.", { latest: { ...e, id } });
      return { expenseId: id, duplicate: true };
    }
    requireOpen(ctx);
    const members = await readMembers(tx, db, params.tripId);
    const built = buildExpense(input, members, ctx);
    const now = Date.now();
    const doc: Omit<ExpenseDoc, "id"> = {
      title: input.title,
      amountMinor: input.amountMinor,
      category: input.category,
      occurredAt: input.occurredAt,
      paidBy: input.paidBy,
      splitType: input.splitType,
      exactMinor: input.splitType === "exact" ? input.exactMinor : undefined,
      shares: input.splitType === "shares" ? input.shares : undefined,
      percentBp: input.splitType === "percent" ? input.percentBp : undefined,
      isFixedCost: input.isFixedCost ?? false,
      stopId: input.stopId ?? null,
      kind: "expense",
      ...built,
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
      updatedBy: user.uid,
      version: 1,
    };
    tx.create(ref, doc);
    bumpLedger(tx, db, params.tripId);
    const payer = members.find((m) => m.id === input.paidBy)?.displayName ?? "Someone";
    logActivity(tx, db, params.tripId, ctx.me.displayName, `added “${input.title}” ${formatMoney(input.amountMinor, ctx.trip.baseCurrency)} paid by ${payer}`);
    return { expenseId: id, duplicate: false };
  });
});
