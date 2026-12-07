import type { Expense, Member, MemberId } from "./types";

export interface BalanceRow {
  memberId: MemberId;
  /** Paid for real expenses (excludes settlement payments). */
  paidMinor: number;
  /** Consumed: sum of the member's saved shares of real expenses. */
  consumedMinor: number;
  /** Settlement payments sent / received. */
  settledOutMinor: number;
  settledInMinor: number;
  /** Positive = is owed money, negative = owes money. */
  netMinor: number;
}

/**
 * Net balance per member: paid − consumed, adjusted by recorded settlement payments.
 * A payer's own share cancels out automatically (they pay X and consume their share of X).
 * Optional `upTo` (epoch ms, inclusive) gives the balance at any point in the trip.
 */
export function computeBalances(members: Pick<Member, "id">[], expenses: Expense[], upTo?: number): Record<MemberId, BalanceRow> {
  const rows: Record<MemberId, BalanceRow> = {};
  const ensure = (id: MemberId) =>
    (rows[id] ??= { memberId: id, paidMinor: 0, consumedMinor: 0, settledOutMinor: 0, settledInMinor: 0, netMinor: 0 });
  for (const m of members) ensure(m.id);

  for (const e of expenses) {
    if (upTo != null && e.occurredAt > upTo) continue;
    if (e.kind === "settlement") {
      // paidBy sends money to each "share" holder (normally a single recipient).
      const sender = ensure(e.paidBy);
      sender.settledOutMinor += e.amountMinor;
      sender.netMinor += e.amountMinor;
      for (const [to, amt] of Object.entries(e.sharesMinor)) {
        const r = ensure(to);
        r.settledInMinor += amt;
        r.netMinor -= amt;
      }
      continue;
    }
    const payer = ensure(e.paidBy);
    payer.paidMinor += e.amountMinor;
    payer.netMinor += e.amountMinor;
    for (const [id, amt] of Object.entries(e.sharesMinor)) {
      const r = ensure(id);
      r.consumedMinor += amt;
      r.netMinor -= amt;
    }
  }
  return rows;
}

export function netMap(rows: Record<MemberId, BalanceRow>): Record<MemberId, number> {
  const out: Record<MemberId, number> = {};
  for (const [id, r] of Object.entries(rows)) out[id] = r.netMinor;
  return out;
}

/** Itemised contribution of each expense to one member's balance. */
export function explainBalance(memberId: MemberId, expenses: Expense[]) {
  return expenses
    .map((e) => {
      const share = e.sharesMinor[memberId] ?? 0;
      const paid = e.paidBy === memberId ? e.amountMinor : 0;
      const effect = e.kind === "settlement" ? paid - share : paid - share;
      return { expense: e, paid, share, effect };
    })
    .filter((x) => x.paid !== 0 || x.share !== 0);
}
