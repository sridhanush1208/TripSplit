"use client";

import { ChevronDown, Clock } from "lucide-react";
import { useMemo, useState } from "react";
import { CATEGORY_META } from "@/components/icons";
import { SettlementPlan } from "@/components/trip/SettlementPlan";
import { useTrip } from "@/components/trip/TripProvider";
import { Avatar, Badge, Card } from "@/components/ui";
import { computeBalances, explainBalance } from "@/domain/balances";
import { formatMoney } from "@/domain/money";
import { dayKey, dayRange, endOfDay, formatDay, formatInTz, tripDayNumber } from "@/domain/time";
import { cn } from "@/lib/cn";

export default function BalancesPage() {
  const { members, expenses, currency, trip, tz, me } = useTrip();
  const days = useMemo(() => {
    const keys = new Set(dayRange(trip.startDate, trip.endDate));
    for (const e of expenses) keys.add(dayKey(e.occurredAt, tz));
    return [...keys].sort();
  }, [trip.startDate, trip.endDate, expenses, tz]);
  const [sel, setSel] = useState<number | null>(null); // null = live / now
  const idx = sel ?? days.length;
  const [open, setOpen] = useState<string | null>(null);
  const atEnd = idx >= days.length;
  const upTo = atEnd ? undefined : endOfDay(days[idx], tz);
  const rows = useMemo(() => computeBalances(members, expenses, upTo), [members, expenses, upTo]);
  const maxAbs = Math.max(1, ...Object.values(rows).map((r) => Math.abs(r.netMinor)));
  const dayLabel = (n: number) => (n >= 1 ? `Day ${n}` : "Before the trip");

  return (
    <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
      <section>
        <Card className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">Who owes, who is owed</h2>
            <Badge tone={atEnd ? "pos" : "brand"}>
              <Clock className="h-3 w-3" /> {atEnd ? "Live" : `As of end of ${formatDay(endOfDay(days[idx], tz), tz)}`}
            </Badge>
          </div>
          <div className="mt-4">
            <input
              type="range"
              min={0}
              max={days.length}
              value={idx}
              onChange={(e) => setSel(Number(e.target.value) >= days.length ? null : Number(e.target.value))}
              className="w-full accent-brand-600"
              aria-label="See balances at a point in the trip"
            />
            <div className="mt-1 flex justify-between text-[11px] font-semibold text-muted">
              <span>Start</span>
              <span className="text-brand-700">{atEnd ? "Now (all expenses)" : dayLabel(tripDayNumber(upTo!, trip.startDate, tz))}</span>
              <span>Now</span>
            </div>
          </div>
          <ul className="mt-4 space-y-2">
            {members.map((m) => {
              const r = rows[m.id];
              const net = r?.netMinor ?? 0;
              const pct = (Math.abs(net) / maxAbs) * 50;
              const isOpen = open === m.id;
              const items = isOpen ? explainBalance(m.id, expenses.filter((e) => upTo == null || e.occurredAt <= upTo)) : [];
              return (
                <li key={m.id} className="rounded-2xl border border-line">
                  <button type="button" onClick={() => setOpen(isOpen ? null : m.id)} className="flex w-full items-center gap-3 p-3 text-left">
                    <Avatar name={m.displayName} color={m.color} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate font-bold">
                        {m.displayName}
                        {m.id === me?.id && <span className="text-xs font-semibold text-muted">(you)</span>}
                        {m.leftAt && <Badge>left</Badge>}
                      </p>
                      <div className="relative mt-1.5 h-2 rounded-full bg-canvas">
                        <span className="absolute left-1/2 top-0 h-2 w-px bg-line" />
                        <span
                          className={cn("absolute top-0 h-2 rounded-full", net >= 0 ? "bg-pos" : "bg-neg")}
                          style={net >= 0 ? { left: "50%", width: `${pct}%` } : { right: "50%", width: `${pct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] font-semibold text-muted">
                        paid {formatMoney(r?.paidMinor ?? 0, currency)} · consumed {formatMoney(r?.consumedMinor ?? 0, currency)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={cn("font-extrabold tabular", net > 0 ? "text-pos" : net < 0 ? "text-neg" : "text-muted")}>
                        {net > 0 ? "+" : net < 0 ? "−" : ""}
                        {formatMoney(Math.abs(net), currency)}
                      </p>
                      <p className="text-[11px] font-semibold text-muted">{net > 0 ? "is owed" : net < 0 ? "owes" : "settled"}</p>
                    </div>
                    <ChevronDown className={cn("h-4 w-4 text-muted transition", isOpen && "rotate-180")} />
                  </button>
                  {isOpen && (
                    <div className="border-t border-line px-3 py-2">
                      <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">Why this balance</p>
                      {items.length === 0 ? (
                        <p className="py-2 text-sm text-muted">No expenses involve {m.displayName} yet.</p>
                      ) : (
                        <ul className="divide-y divide-line text-sm">
                          {items.map(({ expense: e, paid, share, effect }) => {
                            const Icon = CATEGORY_META[e.category].icon;
                            return (
                              <li key={e.id} className="flex items-center gap-2 py-1.5">
                                <Icon className="h-4 w-4 shrink-0 text-muted" />
                                <span className="min-w-0 flex-1 truncate">
                                  {e.title}
                                  <span className="text-xs text-muted">
                                    {" "}
                                    · {formatInTz(e.occurredAt, tz, { day: "numeric", month: "short" })}
                                    {e.kind === "settlement" ? " · payment" : paid ? ` · paid ${formatMoney(paid, currency)}` : ""}
                                    {e.kind !== "settlement" && share ? ` · share ${formatMoney(share, currency)}` : ""}
                                  </span>
                                </span>
                                <span className={cn("font-bold tabular", effect >= 0 ? "text-pos" : "text-neg")}>
                                  {effect >= 0 ? "+" : "−"}
                                  {formatMoney(Math.abs(effect), currency)}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-xs text-muted">Balance = what you paid − your share of what you were part of. Tap a person to see every expense behind their number.</p>
        </Card>
      </section>
      <section>
        <SettlementPlan />
      </section>
    </div>
  );
}
