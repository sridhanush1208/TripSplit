import { adminDb } from "@/lib/firebase/admin";
import { formatMoney } from "@/domain/money";
import { expenseSchema } from "@/lib/schemas";
import { parse, route } from "@/lib/server/http";
import { buildExpense, bumpLedger, expenseRef, loadTrip, logActivity, newId, readMembers, requireOpen } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";

export const POST = route(async ({ user, params, body }) => {
  const input = parse(expenseSchema, body);
  const db = adminDb();
  const id = newId();
  await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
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
    tx.set(expenseRef(db, params.tripId, id), doc);
    bumpLedger(tx, db, params.tripId);
    const payer = members.find((m) => m.id === input.paidBy)?.displayName ?? "Someone";
    logActivity(tx, db, params.tripId, ctx.me.displayName, `added “${input.title}” ${formatMoney(input.amountMinor, ctx.trip.baseCurrency)} paid by ${payer}`);
  });
  return { expenseId: id };
});
