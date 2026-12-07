import type { MemberId, SplitType } from "./types";

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * Largest-remainder allocation of an integer total across integer weights.
 * - Every participant gets floor(total * w / W).
 * - Leftover units go one at a time to the largest remainders; ties are broken by
 *   the order of `weights` (callers pass members in join order), so results are deterministic.
 * The returned amounts always sum exactly to `total`.
 */
export function allocate(total: number, weights: { id: MemberId; weight: number }[]): Record<MemberId, number> {
  if (!Number.isSafeInteger(total) || total < 0) throw new Error("total must be a non-negative integer");
  const positive = weights.filter((w) => w.weight > 0);
  if (positive.length === 0) throw new Error("at least one positive weight is required");
  const W = positive.reduce((s, w) => s + BigInt(w.weight), BigInt(0));
  const T = BigInt(total);
  const rows = positive.map((w, index) => {
    const numerator = T * BigInt(w.weight);
    return { id: w.id, index, base: numerator / W, remainder: numerator % W };
  });
  let assigned = rows.reduce((s, r) => s + r.base, BigInt(0));
  const out: Record<MemberId, number> = {};
  for (const r of rows) out[r.id] = Number(r.base);
  const byRemainder = [...rows].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  let i = 0;
  while (assigned < T) {
    out[byRemainder[i % byRemainder.length].id] += 1;
    assigned += BigInt(1);
    i += 1;
  }
  return out;
}

export interface SplitInput {
  amountMinor: number;
  splitType: SplitType;
  /** Participants in deterministic order (join order, then id). */
  participants: MemberId[];
  exactMinor?: Record<MemberId, number>;
  /** Integer weights for "shares" split (e.g. 2 for a couple). */
  shares?: Record<MemberId, number>;
  /** Percentages in basis points (100% = 10000) for "percent" split. */
  percentBp?: Record<MemberId, number>;
}

/** Compute the final share per participant. Shares always sum exactly to amountMinor. */
export function computeShares(input: SplitInput): Result<Record<MemberId, number>> {
  const { amountMinor, splitType } = input;
  const participants = Array.from(new Set(input.participants));
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return { ok: false, error: "Amount must be greater than zero" };
  if (participants.length === 0) return { ok: false, error: "Pick at least one person to split with" };

  switch (splitType) {
    case "equal":
      return { ok: true, value: allocate(amountMinor, participants.map((id) => ({ id, weight: 1 }))) };
    case "shares": {
      const weights = participants.map((id) => ({ id, weight: input.shares?.[id] ?? 1 }));
      if (weights.some((w) => !Number.isInteger(w.weight) || w.weight < 0)) return { ok: false, error: "Shares must be whole numbers" };
      if (weights.every((w) => w.weight === 0)) return { ok: false, error: "At least one person needs a share" };
      return { ok: true, value: withZeros(participants, allocate(amountMinor, weights)) };
    }
    case "percent": {
      const weights = participants.map((id) => ({ id, weight: input.percentBp?.[id] ?? 0 }));
      if (weights.some((w) => !Number.isInteger(w.weight) || w.weight < 0)) return { ok: false, error: "Percentages must be positive" };
      const sum = weights.reduce((s, w) => s + w.weight, 0);
      if (sum !== 10000) return { ok: false, error: `Percentages add up to ${(sum / 100).toFixed(2)}%, not 100%` };
      return { ok: true, value: withZeros(participants, allocate(amountMinor, weights)) };
    }
    case "exact": {
      const out: Record<MemberId, number> = {};
      let sum = 0;
      for (const id of participants) {
        const v = input.exactMinor?.[id] ?? 0;
        if (!Number.isSafeInteger(v) || v < 0) return { ok: false, error: "Exact amounts must be positive" };
        out[id] = v;
        sum += v;
      }
      if (sum !== amountMinor) {
        const diff = amountMinor - sum;
        return {
          ok: false,
          error: diff > 0 ? `EXACT_SHORT:${diff}` : `EXACT_OVER:${-diff}`,
        };
      }
      return { ok: true, value: out };
    }
    default:
      return { ok: false, error: "Unknown split type" };
  }
}

function withZeros(participants: MemberId[], shares: Record<MemberId, number>) {
  const out: Record<MemberId, number> = {};
  for (const id of participants) out[id] = shares[id] ?? 0;
  return out;
}

export function sumShares(shares: Record<MemberId, number>): number {
  return Object.values(shares).reduce((s, v) => s + v, 0);
}
