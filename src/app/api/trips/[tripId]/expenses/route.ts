import { adminDb } from "@/lib/firebase/admin";
import { formatMoney } from "@/domain/money";
import { createExpenseSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { expenseFingerprint, hashId } from "@/lib/server/idempotency";
import { buildExpense, bumpLedger, expenseRef, expenseRequestRef, loadTrip, logActivity, readMembers, requireOpen } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";

/** Stored once per create request, separately from the (editable, deletable) expense it produced. */
interface ExpenseRequestDoc {
  fingerprint: string;
  expenseId: string;
  createdBy: string;
  createdAt: number;
}

/**
 * Add an expense. Retry-safe per draft: the form makes one `requestId` when it opens. The first save stores
 * a request record (a fingerprint of the draft and the expense it created) in the same transaction as the
 * expense. A repeat of that request then:
 * - with the same draft, returns the original expense (or reports it was deleted) and never adds another;
 * - with a different draft (amount, split, people, time…), is refused with 409.
 * The record outlives the expense, so a late retry can't bring back a charge someone deleted.
 */
export const POST = route(async ({ user, params, body }) => {
  const input = parse(createExpenseSchema, body);
  const db = adminDb();
  const fingerprint = expenseFingerprint(input);
  const id = hashId("exp", params.tripId, user.uid, input.requestId);
  const ref = expenseRef(db, params.tripId, id);
  const requestRef = expenseRequestRef(db, params.tripId, hashId("req", params.tripId, user.uid, input.requestId));
  return db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    const prior = await tx.get(requestRef);
    if (prior.exists) {
      const record = prior.data() as ExpenseRequestDoc;
      if (record.fingerprint !== fingerprint) {
        throw new HttpError(409, "This expense was already saved with different details (your connection may have dropped). Open it from the list to change it.");
      }
      const saved = await tx.get(expenseRef(db, params.tripId, record.expenseId));
      return { expenseId: record.expenseId, duplicate: true, deleted: !saved.exists };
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
    tx.create(requestRef, { fingerprint, expenseId: id, createdBy: user.uid, createdAt: now } satisfies ExpenseRequestDoc);
    bumpLedger(tx, db, params.tripId);
    const payer = members.find((m) => m.id === input.paidBy)?.displayName ?? "Someone";
    logActivity(tx, db, params.tripId, ctx.me.displayName, `added “${input.title}” ${formatMoney(input.amountMinor, ctx.trip.baseCurrency)} paid by ${payer}`);
    return { expenseId: id, duplicate: false, deleted: false };
  });
});
