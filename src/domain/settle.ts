import type { MemberId, Transfer } from "./types";

/** Exact search is used when at most this many people have a non-zero balance. */
export const EXACT_LIMIT = 16;

export interface SettlementPlan {
  transfers: Transfer[];
  /** "exact" = provably the minimum number of payments; "greedy" = simplified, not guaranteed minimal. */
  method: "exact" | "greedy";
  /** Number of raw pairwise debts before simplification (for the before/after view). */
  label: "Minimum payments" | "Simplified settlement";
}

type Entry = { id: MemberId; amount: number };

function sortEntries(a: Entry, b: Entry) {
  return b.amount - a.amount || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

/** Largest debtor pays largest creditor, repeatedly. At most n − 1 payments. Deterministic. */
export function greedySettle(net: Record<MemberId, number>): Transfer[] {
  const debtors: Entry[] = [];
  const creditors: Entry[] = [];
  for (const [id, v] of Object.entries(net)) {
    if (v < 0) debtors.push({ id, amount: -v });
    else if (v > 0) creditors.push({ id, amount: v });
  }
  const transfers: Transfer[] = [];
  while (debtors.length && creditors.length) {
    debtors.sort(sortEntries);
    creditors.sort(sortEntries);
    const d = debtors[0];
    const c = creditors[0];
    const amt = Math.min(d.amount, c.amount);
    transfers.push({ from: d.id, to: c.id, amountMinor: amt });
    d.amount -= amt;
    c.amount -= amt;
    if (d.amount === 0) debtors.shift();
    if (c.amount === 0) creditors.shift();
  }
  return transfers;
}

/**
 * Minimum number of payments.
 * The minimum equals (people with non-zero balance) − (max number of disjoint zero-sum groups).
 * A bitmask DP finds that maximum partition exactly; within each group (which has no smaller
 * zero-sum subgroup) greedy needs exactly size − 1 payments, which is optimal.
 */
export function settle(netInput: Record<MemberId, number>): SettlementPlan {
  const total = Object.values(netInput).reduce((s, v) => s + v, 0);
  if (total !== 0) throw new Error(`Balances do not sum to zero (${total})`);

  const entries = Object.entries(netInput)
    .filter(([, v]) => v !== 0)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const n = entries.length;
  if (n === 0) return { transfers: [], method: "exact", label: "Minimum payments" };
  if (n > EXACT_LIMIT) return { transfers: greedySettle(netInput), method: "greedy", label: "Simplified settlement" };

  const values = entries.map(([, v]) => v);
  const size = 1 << n;
  const sum = new Float64Array(size);
  const dp = new Int8Array(size);
  for (let m = 1; m < size; m++) {
    const low = m & -m;
    const i = 31 - Math.clz32(low);
    sum[m] = sum[m ^ low] + values[i];
  }
  for (let m = 1; m < size; m++) {
    let best = 0;
    for (let i = 0; i < n; i++) {
      if (m & (1 << i)) {
        const v = dp[m ^ (1 << i)];
        if (v > best) best = v;
      }
    }
    dp[m] = best + (sum[m] === 0 ? 1 : 0);
  }

  // Reconstruct the chain of zero-sum masks: full ⊃ z1 ⊃ z2 ⊃ … ⊃ 0.
  const zeroMasks: number[] = [];
  let m = size - 1;
  while (m) {
    if (sum[m] === 0) zeroMasks.push(m);
    const target = dp[m] - (sum[m] === 0 ? 1 : 0);
    let next = -1;
    for (let i = 0; i < n; i++) {
      if (m & (1 << i) && dp[m ^ (1 << i)] === target) {
        next = m ^ (1 << i);
        break;
      }
    }
    m = next;
  }
  zeroMasks.push(0);

  const transfers: Transfer[] = [];
  for (let k = 0; k < zeroMasks.length - 1; k++) {
    const group = zeroMasks[k] & ~zeroMasks[k + 1];
    if (!group) continue;
    const sub: Record<MemberId, number> = {};
    for (let i = 0; i < n; i++) if (group & (1 << i)) sub[entries[i][0]] = values[i];
    transfers.push(...greedySettle(sub));
  }
  transfers.sort((a, b) => b.amountMinor - a.amountMinor || (a.from < b.from ? -1 : 1));
  return { transfers, method: "exact", label: "Minimum payments" };
}

/** Raw pairwise debts (who owes whom per expense, netted per pair) for the before/after view. */
export function rawDebtCount(expenses: { kind: string; paidBy: MemberId; sharesMinor: Record<MemberId, number> }[]): number {
  const pair = new Map<string, number>();
  for (const e of expenses) {
    if (e.kind === "settlement") continue;
    for (const [id, amt] of Object.entries(e.sharesMinor)) {
      if (id === e.paidBy || amt === 0) continue;
      const [a, b] = id < e.paidBy ? [id, e.paidBy] : [e.paidBy, id];
      const sign = id < e.paidBy ? 1 : -1;
      pair.set(`${a}|${b}`, (pair.get(`${a}|${b}`) ?? 0) + sign * amt);
    }
  }
  return [...pair.values()].filter((v) => v !== 0).length;
}

/**
 * Largest settle-up payment `from` → `to` that still makes sense: no more than `from` owes and no more
 * than `to` is owed. A suggested transfer always fits, so recording the same suggestion twice (two
 * people tapping "Mark as paid", or a retry) is caught because the second one no longer fits.
 */
export function maxSettlement(net: Record<string, number>, from: string, to: string): number {
  return Math.max(0, Math.min(-(net[from] ?? 0), net[to] ?? 0));
}

/**
 * Idempotency key for recording one suggested payment: who pays whom, how much, the trip's ledger
 * revision (a counter the server advances on every expense or settlement change) and a SHA-256 digest
 * of the balances the suggestion was computed from. Everyone looking at the same suggestion gets the
 * same key, so double taps, retries and two people pressing "Mark as paid" record it once. The revision
 * only ever increases, so a genuinely new payment always gets a new key. The digest binds the key to the
 * balances actually shown: the browser receives the revision and the expenses through separate live
 * listeners, and an old suggestion paired with a fresh revision must not pass. Fixed size for any group.
 */
export async function settlementKey(from: string, to: string, amountMinor: number, ledgerRev: number, net: Record<string, number>): Promise<string> {
  const state = Object.keys(net)
    .filter((k) => net[k] !== 0)
    .sort()
    .map((k) => `${k}:${net[k]}`)
    .join(",");
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  const hex = Array.from(new Uint8Array(digest).slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("");
  return `v4|${from}>${to}|${amountMinor}|r${ledgerRev}|${hex}`;
}
