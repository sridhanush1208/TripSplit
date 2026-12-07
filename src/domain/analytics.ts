import { computeBalances } from "./balances";
import { dayKey, dayRange } from "./time";
import { CATEGORIES, type Category, type Expense, type Member, type MemberId } from "./types";

export interface TripAnalytics {
  totalMinor: number;
  expenseCount: number;
  perPerson: { memberId: MemberId; paidMinor: number; consumedMinor: number; netMinor: number }[];
  byCategory: { category: Category; amountMinor: number }[];
  byDay: { day: string; amountMinor: number; cumulativeMinor: number }[];
  byStop: { stopId: string | null; amountMinor: number }[];
  topExpense: Expense | null;
}

export function computeAnalytics(args: {
  members: Member[];
  expenses: Expense[];
  tz: string;
  startDate: string;
  endDate: string;
}): TripAnalytics {
  const real = args.expenses.filter((e) => e.kind !== "settlement");
  const totalMinor = real.reduce((s, e) => s + e.amountMinor, 0);
  const balances = computeBalances(args.members, args.expenses);

  const perPerson = args.members.map((m) => {
    const b = balances[m.id];
    return { memberId: m.id, paidMinor: b?.paidMinor ?? 0, consumedMinor: b?.consumedMinor ?? 0, netMinor: b?.netMinor ?? 0 };
  });

  const cat = new Map<Category, number>();
  for (const c of CATEGORIES) cat.set(c, 0);
  for (const e of real) cat.set(e.category, (cat.get(e.category) ?? 0) + e.amountMinor);
  const byCategory = [...cat.entries()].map(([category, amountMinor]) => ({ category, amountMinor })).filter((c) => c.amountMinor > 0);

  const dayTotals = new Map<string, number>();
  for (const e of real) {
    const k = dayKey(e.occurredAt, args.tz);
    dayTotals.set(k, (dayTotals.get(k) ?? 0) + e.amountMinor);
  }
  const days = new Set(dayRange(args.startDate, args.endDate));
  for (const k of dayTotals.keys()) days.add(k);
  let running = 0;
  const byDay = [...days].sort().map((day) => {
    const amountMinor = dayTotals.get(day) ?? 0;
    running += amountMinor;
    return { day, amountMinor, cumulativeMinor: running };
  });

  const stop = new Map<string | null, number>();
  for (const e of real) stop.set(e.stopId ?? null, (stop.get(e.stopId ?? null) ?? 0) + e.amountMinor);
  const byStop = [...stop.entries()].map(([stopId, amountMinor]) => ({ stopId, amountMinor }));

  const topExpense = real.reduce<Expense | null>((best, e) => (!best || e.amountMinor > best.amountMinor ? e : best), null);

  return { totalMinor, expenseCount: real.length, perPerson, byCategory, byDay, byStop, topExpense };
}
