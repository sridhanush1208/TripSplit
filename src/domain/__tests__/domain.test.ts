import { describe, expect, it } from "vitest";
import type { Expense, Member } from "../types";
import { SCENARIOS } from "../scenarios";
import { computeShares, allocate, sumShares } from "../split";
import { parseToMinor, minorToDecimalString } from "../money";
import { fromLocalInput, toLocalInput, dayKey, tripDayNumber, resolveInputTime } from "../time";
import { maxSettlement, settle, settlementKey } from "../settle";
import { computeBalances, netMap } from "../balances";
import { checkParticipants, defaultParticipants, isEligible } from "../eligibility";
import { settlementSchema } from "../../lib/schemas";
import { csvCell } from "../../lib/csv";
import { estimateLeg, haversineKm, routeDistanceKm } from "../route";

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

describe("same-minute join (regression)", () => {
  // Neha joins at 13:00:40; someone opens Quick Add at 13:00:55. The time field shows 13:00.
  const tz = "Asia/Kolkata";
  const joinedAt = fromLocalInput("2026-12-04T13:00", tz) + 40_000;
  const openedAt = joinedAt + 15_000;
  const members: Member[] = [
    { id: "A", displayName: "Aman", role: "admin", joinedAt: 0, leftAt: null },
    { id: "N", displayName: "Neha", role: "member", joinedAt, leftAt: null },
  ];
  const field = { value: toLocalInput(openedAt, tz), ms: openedAt };

  it("an untouched time field keeps the exact second, so the pre-selected late joiner is accepted", () => {
    const picked = defaultParticipants(members, openedAt);
    expect(picked).toEqual(["A", "N"]);
    const occurredAt = resolveInputTime(field.value, tz, field);
    expect(occurredAt).toBe(openedAt);
    expect(checkParticipants({ members, participants: picked, occurredAt, actorIsAdmin: false }).ok).toBe(true);
  });

  it("the old behaviour (rounding to the minute) would have rejected the same save", () => {
    const rounded = fromLocalInput(field.value, tz);
    expect(rounded).toBeLessThan(joinedAt);
    expect(checkParticipants({ members, participants: ["A", "N"], occurredAt: rounded, actorIsAdmin: false }).ok).toBe(false);
  });

  it("a time the user actually changes is used as typed", () => {
    expect(resolveInputTime("2026-12-04T19:00", tz, field)).toBe(fromLocalInput("2026-12-04T19:00", tz));
  });
});

describe("join and leave boundaries (join inclusive, leave exclusive)", () => {
  // Neha joins at 13:00:20 and leaves at 13:00:45 on the same minute.
  const tz = "Asia/Kolkata";
  const joinedAt = fromLocalInput("2026-12-04T13:00", tz) + 20_000;
  const leftAt = joinedAt + 25_000;
  const neha = { joinedAt, leftAt };
  const members: Member[] = [
    { id: "A", displayName: "Aman", role: "admin", joinedAt: 0, leftAt: null },
    { id: "N", displayName: "Neha", role: "member", ...neha },
  ];

  it.each([
    ["1 ms before joining", joinedAt - 1, false],
    ["exactly at the join time", joinedAt, true],
    ["1 ms after joining", joinedAt + 1, true],
    ["1 ms before leaving", leftAt - 1, true],
    ["exactly at the leave time", leftAt, false],
    ["1 ms after leaving", leftAt + 1, false],
  ])("an expense %s: included = %s", (_label, at, included) => {
    expect(isEligible(neha, at)).toBe(included);
    expect(defaultParticipants(members, at).includes("N")).toBe(included);
    // A Member can save her in it exactly when she was on the trip; otherwise only an Admin can.
    expect(checkParticipants({ members, participants: ["A", "N"], occurredAt: at, actorIsAdmin: false }).ok).toBe(included);
  });

  it("rounding the leave time to the minute would wrongly drop an expense from just before she left", () => {
    const spentAt = leftAt - 5_000; // 13:00:40, while she was still there
    expect(isEligible(neha, spentAt)).toBe(true);
    const roundedLeave = fromLocalInput(toLocalInput(leftAt, tz), tz); // 13:00:00
    expect(isEligible({ joinedAt, leftAt: roundedLeave }, spentAt)).toBe(false);
  });
});

describe("settle-up payments can't be recorded twice", () => {
  it("a suggested transfer fits once; the same transfer again does not", () => {
    const net = { A: 490000, R: -170000, K: -290000, N: -30000 };
    expect(maxSettlement(net, "R", "A")).toBe(170000);
    const after = { ...net, A: net.A - 170000, R: 0 }; // R → A ₹1,700 recorded
    expect(maxSettlement(after, "R", "A")).toBe(0);
  });

  it("partial payments are allowed up to what is still owed", () => {
    const net = { A: 500, B: -500 };
    expect(maxSettlement(net, "B", "A")).toBe(500);
    expect(maxSettlement({ A: 200, B: -200 }, "B", "A")).toBe(200);
  });

  it("someone who is owed money can't be recorded as paying", () => {
    expect(maxSettlement({ A: 500, B: -500 }, "A", "B")).toBe(0);
  });
});

describe("settle-up idempotency key", () => {
  const net = { A: 490000, R: -170000, K: -290000, N: -30000, Z: 0 };
  it("is the same for everyone looking at the same suggestion (key order and zero balances don't matter)", async () => {
    const shuffled = { Z: 0, N: -30000, K: -290000, R: -170000, A: 490000 };
    expect(await settlementKey("K", "A", 200, 7, shuffled)).toBe(await settlementKey("K", "A", 200, 7, net));
  });
  it("changes with every ledger revision, even if balances return to an earlier state (regression)", async () => {
    expect(await settlementKey("K", "A", 200, 9, net)).not.toBe(await settlementKey("K", "A", 200, 7, net));
  });
  it("updates delivered out of order: an old suggestion paired with a fresh revision gets a different key (regression)", async () => {
    // The browser has the new revision (8) but still shows balances from before someone's ₹2 payment.
    const fresh = { ...net, A: net.A - 200, K: net.K + 200 };
    const server = await settlementKey("K", "A", 200, 8, fresh);
    expect(await settlementKey("K", "A", 200, 8, net)).not.toBe(server);
    expect(await settlementKey("K", "A", 200, 8, fresh)).toBe(server);
  });
  it("differs by payer, receiver and amount", async () => {
    const k = await settlementKey("K", "A", 200, 7, net);
    expect(await settlementKey("R", "A", 200, 7, net)).not.toBe(k);
    expect(await settlementKey("K", "N", 200, 7, net)).not.toBe(k);
    expect(await settlementKey("K", "A", 300, 7, net)).not.toBe(k);
  });
  it("stays a fixed, API-accepted size for any group or ledger size", async () => {
    const uid = (i: number) => `u${String(i).padStart(27, "0")}`; // Firebase uids are 28 chars
    const sizes = new Set<number>();
    for (const people of [2, 70, 500]) {
      const big: Record<string, number> = {};
      for (let i = 0; i < people; i++) big[uid(i)] = (i % 2 ? 1 : -1) * (1234567 + i);
      const key = await settlementKey(uid(0), uid(1), 1234567, 123456789, big);
      sizes.add(key.length);
      expect(key.length).toBeLessThanOrEqual(160);
      expect(settlementSchema.safeParse({ from: uid(0), to: uid(1), amountMinor: 1, idempotencyKey: key }).success).toBe(true);
    }
    expect(sizes.size).toBe(1);
  });
});

describe("CSV export cells", () => {
  it("formula-like text opens as text, plain numbers stay numbers, quotes are escaped", () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell("+91 cab")).toBe(`"'+91 cab"`);
    expect(csvCell("@sum")).toBe(`"'@sum"`);
    expect(csvCell("-cmd")).toBe(`"'-cmd"`);
    expect(csvCell("-12.50")).toBe(`"-12.50"`);
    expect(csvCell("1200.00")).toBe(`"1200.00"`);
    expect(csvCell("Dinner")).toBe(`"Dinner"`);
  });
});

describe("route distance", () => {
  const delhi = { id: "d", lat: 28.6139, lng: 77.209 };
  const jaipur = { id: "j", lat: 26.9124, lng: 75.7873 };
  const ajmer = { id: "a", lat: 26.4499, lng: 74.6399 };

  it("sums each leg's estimate for its own travel mode", () => {
    const modes: Record<string, "train" | "bus"> = { "d>j": "train", "j>a": "bus" };
    const total = routeDistanceKm([delhi, jaipur, ajmer], (f, t) => modes[`${f}>${t}`]);
    expect(total).toBe(estimateLeg("train", haversineKm(delhi, jaipur)).km + estimateLeg("bus", haversineKm(jaipur, ajmer)).km);
  });

  it("uses car when a leg's mode is unknown and skips stops without a map pin", () => {
    const unpinned = { id: "x", lat: null, lng: null };
    expect(routeDistanceKm([delhi, unpinned, jaipur], () => undefined)).toBe(0);
    expect(routeDistanceKm([delhi, jaipur], () => undefined)).toBe(estimateLeg("car", haversineKm(delhi, jaipur)).km);
    expect(routeDistanceKm([delhi], () => undefined)).toBe(0);
  });
});
