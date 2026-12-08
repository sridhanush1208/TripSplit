import { createHash } from "node:crypto";
import { adminDb } from "@/lib/firebase/admin";
import { computeBalances, netMap } from "@/domain/balances";
import { formatMoney } from "@/domain/money";
import { maxSettlement } from "@/domain/settle";
import { settlementSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { expenseRef, loadTrip, logActivity, readExpenses, readMembers, tripRef } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";

/**
 * Record that `from` paid `to` (a settle-up payment). Allowed on closed trips too.
 * Idempotent: the client sends a key for the suggestion it saw (who, whom, amount and the balances it
 * was computed from). The key becomes the payment's document id and is checked in the same transaction
 * that writes it, so retries and concurrent saves of one suggestion return the existing record.
 * As a second guard the server recomputes live balances and refuses a payment larger than `from`
 * still owes or `to` is still owed. Every settlement also writes the trip document, so saves serialise.
 */
export const POST = route(async ({ user, params, body }) => {
  const input = parse(settlementSchema, body);
  if (input.from === input.to) throw new HttpError(400, "Pick two different people");
  const db = adminDb();
  const id = `pay_${createHash("sha256").update(`${params.tripId}|${input.idempotencyKey}`).digest("hex").slice(0, 32)}`;
  const duplicate = await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    const existing = await tx.get(expenseRef(db, params.tripId, id));
    if (existing.exists) {
      const e = existing.data() as ExpenseDoc;
      if (e.kind !== "settlement" || e.paidBy !== input.from || e.participants[0] !== input.to || e.amountMinor !== input.amountMinor) {
        throw new HttpError(409, "This payment key was already used for a different payment");
      }
      return true;
    }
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
    tx.create(expenseRef(db, params.tripId, id), doc);
    tx.update(tripRef(db, params.tripId), { lastSettlementAt: now });
    logActivity(tx, db, params.tripId, ctx.me.displayName, `recorded ${from.displayName} → ${to.displayName} ${formatMoney(input.amountMinor, ctx.trip.baseCurrency)} as paid`);
    return false;
  });
  return { id, duplicate };
});
