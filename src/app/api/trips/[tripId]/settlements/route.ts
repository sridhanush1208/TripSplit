import { adminDb } from "@/lib/firebase/admin";
import { formatMoney } from "@/domain/money";
import { settlementSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { expenseRef, loadTrip, logActivity, newId, readMembers } from "@/lib/server/trips";
import type { ExpenseDoc } from "@/lib/types";

/** Record that `from` paid `to` (a settle-up payment). Allowed on closed trips too. */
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
    logActivity(tx, db, params.tripId, ctx.me.displayName, `recorded ${from.displayName} → ${to.displayName} ${formatMoney(input.amountMinor, ctx.trip.baseCurrency)} as paid`);
  });
  return { id };
});
