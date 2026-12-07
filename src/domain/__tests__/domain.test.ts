import { describe, expect, it } from "vitest";
import type { Expense } from "../types";
import { SCENARIOS } from "../scenarios";
import { computeShares, allocate, sumShares } from "../split";
import { parseToMinor, minorToDecimalString } from "../money";
import { fromLocalInput, toLocalInput, dayKey, tripDayNumber } from "../time";
import { settle } from "../settle";
import { computeBalances, netMap } from "../balances";
import { checkParticipants } from "../eligibility";

describe("Section 5 scenarios (same suite as /lab)", () => {
  for (const s of SCENARIOS) {
    it(s.title, () => {
      const r = s.run();
      expect(r.pass, r.lines.join("\n")).toBe(true);
    });
  }
});

describe("split", () => {
  it("allocates deterministically by order on ties", () => {
    expect(allocate(10, [{ id: "a", weight: 1 }, { id: "b", weight: 1 }, { id: "c", weight: 1 }])).toEqual({ a: 4, b: 3, c: 3 });
    expect(allocate(10, [{ id: "c", weight: 1 }, { id: "a", weight: 1 }, { id: "b", weight: 1 }])).toEqual({ c: 4, a: 3, b: 3 });
  });
  it("shares and percent splits sum exactly", () => {
    const s = computeShares({ amountMinor: 1001, splitType: "shares", participants: ["a", "b"], shares: { a: 2, b: 1 } });
    expect(s.ok && sumShares(s.value)).toBe(1001);
    const p = computeShares({ amountMinor: 999, splitType: "percent", participants: ["a", "b", "c"], percentBp: { a: 3333, b: 3333, c: 3334 } });
    expect(p.ok && sumShares(p.value)).toBe(999);
    const bad = computeShares({ amountMinor: 999, splitType: "percent", participants: ["a", "b"], percentBp: { a: 5000, b: 4000 } });
    expect(bad.ok).toBe(false);
  });
  it("rejects empty split and zero amount", () => {
    expect(computeShares({ amountMinor: 0, splitType: "equal", participants: ["a"] }).ok).toBe(false);
    expect(computeShares({ amountMinor: 10, splitType: "equal", participants: [] }).ok).toBe(false);
  });
});

describe("money", () => {
  it("parses without floats", () => {
    expect(parseToMinor("1,234.5")).toBe(123450);
    expect(parseToMinor("0.1")).toBe(10);
    expect(parseToMinor("12.345")).toBeNull();
    expect(parseToMinor("abc")).toBeNull();
    expect(minorToDecimalString(123405)).toBe("1234.05");
  });
});

describe("time", () => {
  it("round-trips local inputs in the trip timezone", () => {
    const ms = fromLocalInput("2026-12-04T14:00", "Asia/Kolkata");
    expect(new Date(ms).toISOString()).toBe("2026-12-04T08:30:00.000Z");
    expect(toLocalInput(ms, "Asia/Kolkata")).toBe("2026-12-04T14:00");
    expect(dayKey(ms, "Asia/Kolkata")).toBe("2026-12-04");
    expect(tripDayNumber(ms, "2026-12-01", "Asia/Kolkata")).toBe(4);
  });
});

describe("settlement and history", () => {
  it("records settlement payments into balances", () => {
    const members = [{ id: "A" }, { id: "B" }];
    const expenses: Expense[] = [
      { id: "1", title: "x", amountMinor: 1000, category: "food" as const, occurredAt: 1, paidBy: "A", splitType: "equal" as const, participants: ["A", "B"], sharesMinor: { A: 500, B: 500 }, kind: "expense" as const },
      { id: "2", title: "pay", amountMinor: 500, category: "other" as const, occurredAt: 2, paidBy: "B", splitType: "exact" as const, participants: ["A"], sharesMinor: { A: 500 }, kind: "settlement" as const },
    ];
    const net = netMap(computeBalances(members, expenses));
    expect(net).toEqual({ A: 0, B: 0 });
    expect(settle(net).transfers).toEqual([]);
  });
  it("non-admin may keep an override an admin already approved", () => {
    const members = [
      { id: "A", displayName: "A", role: "admin" as const, joinedAt: 0, leftAt: null },
      { id: "N", displayName: "N", role: "member" as const, joinedAt: 100, leftAt: null },
    ];
    const r = checkParticipants({ members, participants: ["A", "N"], occurredAt: 50, actorIsAdmin: false, previousOverrideIds: ["N"] });
    expect(r.ok).toBe(true);
  });
});
