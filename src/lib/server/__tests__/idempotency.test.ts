import { describe, expect, it } from "vitest";
import type { ExpenseInput } from "@/lib/schemas";
import { expenseFingerprint, hashId, stableStringify } from "../idempotency";

// A self-contained draft (not the Rajasthan walkthrough), so a failure elsewhere can't mask these cases.
const draft: ExpenseInput = {
  title: "Museum tickets",
  amountMinor: 10000,
  category: "activities",
  occurredAt: 1_796_000_000_000,
  paidBy: "A",
  splitType: "exact",
  participants: ["A", "K"],
  exactMinor: { A: 6000, K: 4000 },
};

describe("retry contract: stable text and ids", () => {
  it("key order and undefined fields don't change the text", () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: undefined, e: [3, { z: 1, y: 2 }] } })).toBe(stableStringify({ a: { e: [3, { y: 2, z: 1 }], d: 2 }, b: 1 }));
  });

  it("hashId is fixed-size and changes with any part", () => {
    const id = hashId("exp", "trip", "user", "req-1");
    expect(id).toMatch(/^exp_[0-9a-f]{32}$/);
    expect(hashId("exp", "trip", "user", "req-1")).toBe(id);
    expect(hashId("exp", "trip", "user", "req-2")).not.toBe(id);
    expect(hashId("exp", "trip", "other", "req-1")).not.toBe(id);
  });
});

describe("retry contract: expense fingerprint", () => {
  const fp = expenseFingerprint(draft);

  it("the same draft resent matches, whatever the participant or key order", () => {
    expect(expenseFingerprint({ ...draft, participants: ["K", "A"], exactMinor: { K: 4000, A: 6000 } })).toBe(fp);
  });

  it("whitespace around the title and explicit defaults don't count as changes", () => {
    expect(expenseFingerprint({ ...draft, title: "  Museum tickets ", isFixedCost: false, stopId: null })).toBe(fp);
  });

  it("split detail the split type doesn't use is ignored", () => {
    expect(expenseFingerprint({ ...draft, shares: { A: 1, K: 1 } })).toBe(fp);
  });

  it("a changed split is a different draft (₹60/₹40 → ₹40/₹60)", () => {
    expect(expenseFingerprint({ ...draft, exactMinor: { A: 4000, K: 6000 } })).not.toBe(fp);
  });

  it.each([
    ["amount", { amountMinor: 10100 }],
    ["payer", { paidBy: "K" }],
    ["people", { participants: ["A"] }],
    ["time", { occurredAt: draft.occurredAt + 1 }],
    ["title", { title: "Fort tickets" }],
    ["category", { category: "other" as const }],
    ["split type", { splitType: "equal" as const }],
    ["fixed cost", { isFixedCost: true }],
    ["stop", { stopId: "s1" }],
  ])("a changed %s is a different draft", (_name, change) => {
    expect(expenseFingerprint({ ...draft, ...change })).not.toBe(fp);
  });
});
