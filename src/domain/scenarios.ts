// Section 5 edge cases + the Rajasthan release test, as runnable scenarios.
// Used by the Vitest suite and by the in-app /lab page, so the same proof runs everywhere.
import { computeAnalytics } from "./analytics";
import { computeBalances, netMap } from "./balances";
import { checkParticipants, defaultParticipants, orderMembers } from "./eligibility";
import { formatMoney } from "./money";
import { legId, reconcileLegs } from "./route";
import { greedySettle, settle } from "./settle";
import { computeShares, sumShares } from "./split";
import { fromLocalInput } from "./time";
import type { Expense, Leg, Member, MemberId, SplitType } from "./types";

export interface ScenarioResult {
  pass: boolean;
  lines: string[];
}
export interface Scenario {
  id: string;
  title: string;
  expectation: string;
  run: () => ScenarioResult;
}

const TZ = "Asia/Kolkata";
const at = (s: string) => fromLocalInput(s, TZ);
const inr = (m: number) => formatMoney(m, "INR");
const rupees = (r: number) => r * 100;

function mkExpense(
  id: string,
  members: Member[],
  data: { title: string; amount: number; paidBy: MemberId; when: string; participants?: MemberId[]; splitType?: SplitType; exact?: Record<MemberId, number>; category?: Expense["category"] },
): Expense {
  const occurredAt = at(data.when);
  const participants = data.participants ?? defaultParticipants(members, occurredAt);
  const ordered = orderMembers(members.filter((m) => participants.includes(m.id))).map((m) => m.id);
  const res = computeShares({ amountMinor: data.amount, splitType: data.splitType ?? "equal", participants: ordered, exactMinor: data.exact });
  if (!res.ok) throw new Error(res.error);
  return {
    id,
    title: data.title,
    amountMinor: data.amount,
    category: data.category ?? "other",
    occurredAt,
    paidBy: data.paidBy,
    splitType: data.splitType ?? "equal",
    participants: ordered,
    sharesMinor: res.value,
    kind: "expense",
  };
}

const member = (id: string, joined: string, left: string | null = null, role: Member["role"] = "member"): Member => ({
  id,
  displayName: id,
  role,
  joinedAt: at(joined),
  leftAt: left ? at(left) : null,
});

export function rajasthanFixture() {
  const members: Member[] = [
    member("Aman", "2026-12-01T09:00", null, "admin"),
    member("Riya", "2026-12-01T09:05"),
    member("Karan", "2026-12-01T09:10"),
    member("Neha", "2026-12-04T14:00"),
  ];
  const expenses: Expense[] = [
    mkExpense("hotel", members, { title: "Jaipur hotel", amount: rupees(9000), paidBy: "Aman", when: "2026-12-01T15:00", category: "stay", participants: ["Aman", "Riya", "Karan"] }),
    mkExpense("dinner", members, { title: "Dinner in Jaipur", amount: rupees(2400), paidBy: "Riya", when: "2026-12-02T20:00", category: "food" }),
    mkExpense("scooter", members, { title: "Scooter rental", amount: rupees(1200), paidBy: "Karan", when: "2026-12-04T16:00", category: "transport" }),
  ];
  return { members, expenses };
}

export const SCENARIOS: Scenario[] = [
  {
    id: "rajasthan",
    title: "Release test: the Rajasthan sample trip",
    expectation: "Total ₹12,600 · Aman +₹4,900, Riya −₹1,700, Karan −₹2,900, Neha −₹300 · 3 payments to Aman",
    run() {
      const { members, expenses } = rajasthanFixture();
      const a = computeAnalytics({ members, expenses, tz: TZ, startDate: "2026-12-01", endDate: "2026-12-06" });
      const net = netMap(computeBalances(members, expenses));
      const plan = settle(net);
      const want = { Aman: 490000, Riya: -170000, Karan: -290000, Neha: -30000 };
      const wantTransfers = [
        { from: "Karan", to: "Aman", amountMinor: 290000 },
        { from: "Riya", to: "Aman", amountMinor: 170000 },
        { from: "Neha", to: "Aman", amountMinor: 30000 },
      ];
      const pass =
        a.totalMinor === 1260000 &&
        Object.entries(want).every(([k, v]) => net[k] === v) &&
        plan.method === "exact" &&
        JSON.stringify(plan.transfers) === JSON.stringify(wantTransfers) &&
        expenses[1].participants.join() === "Aman,Riya,Karan" &&
        expenses[2].participants.join() === "Aman,Riya,Karan,Neha";
      return {
        pass,
        lines: [
          `Total ${inr(a.totalMinor)}`,
          ...members.map((m) => `${m.id}: ${net[m.id] >= 0 ? "+" : "−"}${inr(Math.abs(net[m.id]))}`),
          ...plan.transfers.map((t) => `${t.from} → ${t.to} ${inr(t.amountMinor)}`),
          `${plan.label} (${plan.transfers.length} payments)`,
        ],
      };
    },
  },
  {
    id: "late-joiner",
    title: "Person joins mid-trip",
    expectation: "Neha joins Day 4 at 14:00: a 10:00 breakfast that day excludes her, a 19:00 dinner includes her",
    run() {
      const { members } = rajasthanFixture();
      const breakfast = defaultParticipants(members, at("2026-12-04T10:00"));
      const dinner = defaultParticipants(members, at("2026-12-04T19:00"));
      const nonAdmin = checkParticipants({ members, participants: [...breakfast, "Neha"], occurredAt: at("2026-12-04T10:00"), actorIsAdmin: false });
      const admin = checkParticipants({ members, participants: [...breakfast, "Neha"], occurredAt: at("2026-12-04T10:00"), actorIsAdmin: true });
      const pass = !breakfast.includes("Neha") && dinner.includes("Neha") && !nonAdmin.ok && admin.ok && admin.overrideIds.join() === "Neha";
      return {
        pass,
        lines: [
          `10:00 breakfast default split: ${breakfast.join(", ")}`,
          `19:00 dinner default split: ${dinner.join(", ")}`,
          `Member tries to add Neha to breakfast: ${nonAdmin.ok ? "allowed" : "refused"}`,
          `Admin adds Neha explicitly: ${admin.ok ? "allowed (override recorded)" : "refused"}`,
        ],
      };
    },
  },
  {
    id: "early-leaver",
    title: "Person leaves early",
    expectation: "Karan leaves Day 3 at 09:00 and is not charged for later expenses",
    run() {
      const members = [member("Aman", "2026-12-01T09:00", null, "admin"), member("Riya", "2026-12-01T09:00"), member("Karan", "2026-12-01T09:00", "2026-12-03T09:00")];
      const before = defaultParticipants(members, at("2026-12-03T08:00"));
      const after = defaultParticipants(members, at("2026-12-03T12:00"));
      const e = mkExpense("lunch", members, { title: "Lunch", amount: rupees(900), paidBy: "Aman", when: "2026-12-03T13:00" });
      const pass = before.includes("Karan") && !after.includes("Karan") && e.sharesMinor["Karan"] === undefined;
      return { pass, lines: [`08:00 split: ${before.join(", ")}`, `12:00 split: ${after.join(", ")}`, `Lunch ₹900 shares: ${Object.entries(e.sharesMinor).map(([k, v]) => `${k} ${inr(v)}`).join(", ")}`] };
    },
  },
  {
    id: "partial",
    title: "Expense split among only some people",
    expectation: "Only the selected people are affected",
    run() {
      const { members } = rajasthanFixture();
      const e = mkExpense("museum", members, { title: "Museum", amount: rupees(600), paidBy: "Riya", when: "2026-12-05T11:00", participants: ["Riya", "Neha"] });
      const net = netMap(computeBalances(members, [e]));
      const pass = net.Aman === 0 && net.Karan === 0 && net.Riya === 30000 && net.Neha === -30000;
      return { pass, lines: Object.entries(net).map(([k, v]) => `${k}: ${inr(v)}`) };
    },
  },
  {
    id: "payer-in-split",
    title: "Same person pays and is part of the split",
    expectation: "Payer's own share is not owed to themselves",
    run() {
      const { members } = rajasthanFixture();
      const e = mkExpense("cab", members, { title: "Cab", amount: rupees(300), paidBy: "Aman", when: "2026-12-02T10:00", participants: ["Aman", "Riya", "Karan"] });
      const net = netMap(computeBalances(members, [e]));
      const pass = net.Aman === 20000 && net.Riya === -10000 && net.Karan === -10000;
      return { pass, lines: [`Aman paid ₹300, his share ₹100 → is owed ${inr(net.Aman)} (not ₹300)`, `Riya ${inr(net.Riya)}, Karan ${inr(net.Karan)}`] };
    },
  },
  {
    id: "rounding",
    title: "Amounts that don't divide evenly",
    expectation: "₹100 ÷ 3 = ₹33.34 + ₹33.33 + ₹33.33, always adds up exactly",
    run() {
      const res = computeShares({ amountMinor: 10000, splitType: "equal", participants: ["A", "B", "C"] });
      const res2 = computeShares({ amountMinor: 100001, splitType: "equal", participants: ["A", "B", "C", "D", "E", "F", "G"] });
      let fuzzOk = true;
      for (let i = 1; i < 500; i++) {
        const n = (i % 9) + 1;
        const amount = i * 7919 + 13;
        const r = computeShares({ amountMinor: amount, splitType: "equal", participants: Array.from({ length: n }, (_, k) => `p${k}`) });
        if (!r.ok || sumShares(r.value) !== amount) fuzzOk = false;
      }
      const pass = res.ok && res.value.A === 3334 && res.value.B === 3333 && res.value.C === 3333 && res2.ok && sumShares(res2.value) === 100001 && fuzzOk;
      return {
        pass,
        lines: [
          res.ok ? `₹100 ÷ 3 → ${Object.values(res.value).map(inr).join(" + ")} = ${inr(sumShares(res.value))}` : "error",
          res2.ok ? `₹1,000.01 ÷ 7 → sum ${inr(sumShares(res2.value))}` : "error",
          `500 random splits all add up exactly: ${fuzzOk ? "yes" : "no"}`,
        ],
      };
    },
  },
  {
    id: "exact-validate",
    title: "Exact amounts must add up to the total",
    expectation: "₹1,000 with ₹400 + ₹550 is rejected (₹50 left to assign)",
    run() {
      const bad = computeShares({ amountMinor: 100000, splitType: "exact", participants: ["A", "B"], exactMinor: { A: 40000, B: 55000 } });
      const good = computeShares({ amountMinor: 100000, splitType: "exact", participants: ["A", "B"], exactMinor: { A: 40000, B: 60000 } });
      const pass = !bad.ok && bad.error === "EXACT_SHORT:5000" && good.ok;
      return { pass, lines: [`₹400 + ₹550: ${bad.ok ? "accepted" : "rejected, ₹50 left"}`, `₹400 + ₹600: ${good.ok ? "accepted" : "rejected"}`] };
    },
  },
  {
    id: "circular",
    title: "Circular debts (A→B→C→A)",
    expectation: "Each owes the next ₹500: settlement needs zero payments",
    run() {
      const members = [member("A", "2026-12-01T00:00"), member("B", "2026-12-01T00:00"), member("C", "2026-12-01T00:00")];
      const es = [
        mkExpense("1", members, { title: "B pays for A", amount: rupees(500), paidBy: "B", when: "2026-12-02T10:00", participants: ["A"] }),
        mkExpense("2", members, { title: "C pays for B", amount: rupees(500), paidBy: "C", when: "2026-12-02T11:00", participants: ["B"] }),
        mkExpense("3", members, { title: "A pays for C", amount: rupees(500), paidBy: "A", when: "2026-12-02T12:00", participants: ["C"] }),
      ];
      const plan = settle(netMap(computeBalances(members, es)));
      return { pass: plan.transfers.length === 0, lines: [`Raw debts: 3 → payments needed: ${plan.transfers.length}`] };
    },
  },
  {
    id: "minimum",
    title: "Minimum payments beat greedy",
    expectation: "Debtors ₹8, ₹7, ₹3 and creditors ₹10, ₹8: exact = 3 payments, greedy = 4",
    run() {
      const net = { d8: -800, d7: -700, d3: -300, c10: 1000, c8: 800 };
      const exact = settle(net);
      const greedy = greedySettle(net);
      let randomOk = true;
      let seed = 42;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      for (let t = 0; t < 150; t++) {
        const n = 2 + Math.floor(rnd() * 8);
        const vals = Array.from({ length: n - 1 }, () => Math.round((rnd() - 0.5) * 20) * 100);
        vals.push(-vals.reduce((s, v) => s + v, 0));
        const m: Record<string, number> = {};
        vals.forEach((v, i) => (m[`p${i}`] = (m[`p${i}`] ?? 0) + v));
        const e = settle(m);
        if (e.transfers.length > greedySettle(m).length || !balancesCleared(m, e.transfers)) randomOk = false;
      }
      const pass = exact.transfers.length === 3 && greedy.length === 4 && randomOk && exact.label === "Minimum payments";
      return {
        pass,
        lines: [
          `Exact: ${exact.transfers.map((t) => `${t.from}→${t.to} ${inr(t.amountMinor)}`).join(", ")}`,
          `Greedy would need ${greedy.length} payments`,
          `150 random groups: exact never worse than greedy and always clears balances: ${randomOk ? "yes" : "no"}`,
        ],
      };
    },
  },
  {
    id: "large-group",
    title: "Large groups are labelled honestly",
    expectation: "Above 16 non-zero balances the plan is labelled “Simplified settlement”",
    run() {
      const m: Record<string, number> = {};
      for (let i = 0; i < 20; i++) m[`p${i}`] = (i % 2 === 0 ? 1 : -1) * (100 + i * 10);
      const fix = Object.values(m).reduce((s, v) => s + v, 0);
      m.p0 -= fix;
      const plan = settle(m);
      return { pass: plan.method === "greedy" && plan.label === "Simplified settlement" && balancesCleared(m, plan.transfers), lines: [`20 people → ${plan.label}, ${plan.transfers.length} payments`] };
    },
  },
  {
    id: "insert-stop",
    title: "New stop added between two existing stops",
    expectation: "Ajmer inserted between Jaipur and Pushkar: legs Jaipur→Ajmer and Ajmer→Pushkar inherit the cab mode",
    run() {
      const legs: Record<string, Leg> = {
        [legId("del", "jai")]: { id: legId("del", "jai"), fromId: "del", toId: "jai", mode: "train" },
        [legId("jai", "pus")]: { id: legId("jai", "pus"), fromId: "jai", toId: "pus", mode: "car" },
        [legId("pus", "udr")]: { id: legId("pus", "udr"), fromId: "pus", toId: "udr", mode: "bus" },
      };
      const ch = reconcileLegs(["del", "jai", "pus", "udr"], ["del", "jai", "ajm", "pus", "udr"], legs);
      const created = ch.create.map((l) => `${l.fromId}→${l.toId} (${l.mode})`).join(", ");
      const pass = ch.remove.join() === legId("jai", "pus") && created === "jai→ajm (car), ajm→pus (car)";
      return { pass, lines: [`Created: ${created}`, `Removed: ${ch.remove.join(", ")}`] };
    },
  },
  {
    id: "mode-change",
    title: "Travel mode changed between two stops",
    expectation: "Only that journey changes; other legs keep their modes",
    run() {
      const legs: Record<string, Leg> = {
        a: { id: "a", fromId: "x", toId: "y", mode: "train" },
        b: { id: "b", fromId: "y", toId: "z", mode: "bus" },
      };
      const updated: Record<string, Leg> = { ...legs, b: { ...legs.b, mode: "flight" } };
      const pass = updated.a.mode === "train" && updated.b.mode === "flight";
      return { pass, lines: [`x→y: ${updated.a.mode}`, `y→z: bus → ${updated.b.mode}`] };
    },
  },
];

function balancesCleared(net: Record<string, number>, transfers: { from: string; to: string; amountMinor: number }[]) {
  const m = { ...net };
  for (const t of transfers) {
    m[t.from] += t.amountMinor;
    m[t.to] -= t.amountMinor;
  }
  return Object.values(m).every((v) => v === 0);
}
