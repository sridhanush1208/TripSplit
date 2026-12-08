import { adminDb } from "@/lib/firebase/admin";
import { computeBalances, netMap } from "@/domain/balances";
import { formatMoney } from "@/domain/money";
import { maxSettlement } from "@/domain/settle";
import { settlementSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { expenseRef, loadTrip, logActivity, newId, readExpenses, readMembers, tripRef } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";

/**
 * Record that `from` paid `to` (a settle-up payment). Allowed on closed trips too.
 * Safe to retry: inside the transaction the server recomputes live balances and refuses a payment
 * larger than `from` still owes or `to` is still owed, so the same suggestion can't be recorded twice.
 * Every settlement also writes the trip document, so two concurrent saves are serialised.
 */
export const POST = route(async ({ user, params, body }) => {
  const input = parse(settlementSchema, body);
  if (input.from === input.to) throw new HttpError(400, "Pick two different people");
  const db = adminDb();
  const id = newId();
  await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    const members = await readMembers(tx, db, params.tripId);
    const from = members.find((m) => m.id === input.from);
    const to = members.find((m) => m.id === input.to);
    if (!from || !to) throw new HttpError(400, "Unknown person");
    const expenses = await readExpenses(tx, db, params.tripId);
    const max = maxSettlement(netMap(computeBalances(members, expenses)), from.id, to.id);
    if (input.amountMinor > max) {
      const cur = ctx.trip.baseCurrency;
      throw new HttpError(
        409,
        max === 0
          ? `${from.displayName} doesn't owe ${to.displayName} anything now. This payment may already have been recorded.`
          : `${from.displayName} can pay ${to.displayName} at most ${formatMoney(max, cur)} now. Part of it may already have been recorded.`,
        { maxMinor: max },
      );
    }
    const now = Date.now();
    const doc: Omit<ExpenseDoc, "id"> = {
      title: `${from.displayName} paid ${to.displayName}`,
      amountMinor: input.amountMinor,
      category: "other",
      occurredAt: input.occurredAt ?? now,
      paidBy: from.id,
      splitType: "exact",
      participants: [to.id],
      sharesMinor: { [to.id]: input.amountMinor },
      kind: "settlement",
      createdBy: user.uid,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
    tx.set(expenseRef(db, params.tripId, id), doc);
    tx.update(tripRef(db, params.tripId), { lastSettlementAt: now });
    logActivity(tx, db, params.tripId, ctx.me.displayName, `recorded ${from.displayName} → ${to.displayName} ${formatMoney(input.amountMinor, ctx.trip.baseCurrency)} as paid`);
  });
  return { id };
});
