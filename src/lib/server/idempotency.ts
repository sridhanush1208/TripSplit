import { createHash } from "node:crypto";
import type { ExpenseInput } from "@/lib/schemas";

/**
 * Retry safety for writes. Pure helpers (no Firestore), so the contract is unit-tested on its own:
 * - `hashId` turns the parts that identify a request into a fixed-size document id.
 * - `expenseFingerprint` reduces an expense draft to what decides its money effect, in a canonical
 *   form, so "the same draft sent again" and "a different draft under the same request id" can be told apart.
 */

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

/** `prefix_` + the first 128 bits of SHA-256 over the parts. Same parts, same id; any change, a new id. */
export function hashId(prefix: string, ...parts: string[]): string {
  return `${prefix}_${sha256(parts.join("|")).slice(0, 32)}`;
}

/** JSON with object keys sorted at every level and `undefined` dropped, so equal values give equal text. */
export function stableStringify(value: unknown): string {
  if (value === undefined) return "null";
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`).join(",")}}`;
}

/** The split detail that matters for the chosen split type (the others are ignored by the server). */
function splitDetail(input: ExpenseInput): Record<string, number> | null {
  if (input.splitType === "exact") return input.exactMinor ?? null;
  if (input.splitType === "shares") return input.shares ?? null;
  if (input.splitType === "percent") return input.percentBp ?? null;
  return null;
}

/**
 * Canonical fingerprint of an expense draft: every field that is saved, participants in sorted order,
 * only the split detail the split type uses, defaults made explicit. Two sends of the same draft match;
 * any change to amount, people, split, time, payer, title, category, stop or fixed-cost flag does not.
 */
export function expenseFingerprint(input: ExpenseInput): string {
  return sha256(
    stableStringify({
      title: input.title.trim(),
      amountMinor: input.amountMinor,
      category: input.category,
      occurredAt: input.occurredAt,
      paidBy: input.paidBy,
      splitType: input.splitType,
      participants: [...input.participants].sort(),
      split: splitDetail(input),
      isFixedCost: input.isFixedCost ?? false,
      stopId: input.stopId ?? null,
    }),
  );
}
