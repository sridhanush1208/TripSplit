"use client";

import { Bookmark, Plus, Receipt, Search, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";
import { CATEGORY_META } from "@/components/icons";
import { ExpenseSheet, type ExpenseSheetMode } from "@/components/trip/ExpenseSheet";
import { useTrip } from "@/components/trip/TripProvider";
import { Avatar, Badge, Button, Card, Chip, EmptyState, Input, Select } from "@/components/ui";
import { computeBalances } from "@/domain/balances";
import { formatMoney } from "@/domain/money";
import { dayKey, formatDay, formatInTz, tripDayNumber } from "@/domain/time";
import { CATEGORIES, type Category } from "@/domain/types";
import { cn } from "@/lib/cn";

type Filter = "all" | "fixed" | Category;

export default function ExpensesPage() {
  const { expenses, members, memberById, me, currency, tz, trip, isClosed, stops } = useTrip();
  const [sheet, setSheet] = useState<ExpenseSheetMode>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [payer, setPayer] = useState("");
  const [q, setQ] = useState("");

  const real = useMemo(() => expenses.filter((e) => e.kind === "expense"), [expenses]);
  const total = real.reduce((s, e) => s + e.amountMinor, 0);
  const balances = useMemo(() => computeBalances(members, expenses), [members, expenses]);
  const mine = me ? balances[me.id] : null;
  const stopName = useMemo(() => new Map(stops.map((s) => [s.id, s.name])), [stops]);

  const filtered = real.filter((e) => {
    if (filter === "fixed" && !e.isFixedCost) return false;
    if (filter !== "all" && filter !== "fixed" && e.category !== filter) return false;
    if (payer && e.paidBy !== payer && !e.participants.includes(payer)) return false;
    if (q && !e.title.toLowerCase().includes(q.toLowerCase())) return false;
    return true;
  });

  const groups = useMemo(() => {
    const map = new Map<string, typeof filtered>();
    for (const e of filtered) {
      const k = dayKey(e.occurredAt, tz);
      map.set(k, [...(map.get(k) ?? []), e]);
    }
    return [...map.entries()].sort(([a], [b]) => (a < b ? 1 : -1));
  }, [filtered, tz]);

  return (
    <div>
      <div className="grid grid-cols-3 gap-3">
        <Card className="p-4">
          <p className="text-xs font-semibold text-muted">Trip total</p>
          <p className="mt-1 whitespace-nowrap text-base font-extrabold tabular sm:text-2xl">{formatMoney(total, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-muted">Your share</p>
          <p className="mt-1 whitespace-nowrap text-base font-extrabold tabular sm:text-2xl">{formatMoney(mine?.consumedMinor ?? 0, currency)}</p>
        </Card>
        <Card className="p-4">
          <p className="text-xs font-semibold text-muted">Your balance</p>
          <p className={cn("mt-1 whitespace-nowrap text-base font-extrabold tabular sm:text-2xl", (mine?.netMinor ?? 0) > 0 ? "text-pos" : (mine?.netMinor ?? 0) < 0 ? "text-neg" : "")}>
            {(mine?.netMinor ?? 0) > 0 ? "+" : ""}
            {formatMoney(mine?.netMinor ?? 0, currency)}
          </p>
          <p className="text-[11px] font-semibold text-muted">{(mine?.netMinor ?? 0) > 0 ? "you are owed" : (mine?.netMinor ?? 0) < 0 ? "you owe" : "all square"}</p>
        </Card>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search expenses" className="h-10 pl-9" aria-label="Search expenses" />
        </div>
        <Select value={payer} onChange={(e) => setPayer(e.target.value)} className="h-10 w-auto" aria-label="Filter by person">
          <option value="">Everyone</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.displayName}
            </option>
          ))}
        </Select>
        {!isClosed && (
          <div className="ml-auto hidden gap-2 md:flex">
            <Button variant="secondary" onClick={() => setSheet({ kind: "add", fixed: true })}>
              <Bookmark className="h-4 w-4" /> Fixed cost
            </Button>
            <Button onClick={() => setSheet({ kind: "add" })}>
              <Plus className="h-4 w-4" /> Add expense
            </Button>
          </div>
        )}
      </div>
      <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4">
        <Chip active={filter === "all"} onClick={() => setFilter("all")}>
          All
        </Chip>
        <Chip active={filter === "fixed"} onClick={() => setFilter("fixed")}>
          <Bookmark className="h-4 w-4" /> Fixed costs
        </Chip>
        {CATEGORIES.map((c) => {
          const meta = CATEGORY_META[c];
          return (
            <Chip key={c} active={filter === c} onClick={() => setFilter(c)}>
              <meta.icon className="h-4 w-4" /> {meta.label}
            </Chip>
          );
        })}
      </div>

      <div className="mt-5 space-y-5">
        {real.length === 0 ? (
          <Card>
            <EmptyState
              icon={<Receipt className="h-7 w-7" />}
              title="No expenses yet"
              body="Add the first one: it takes a few taps. Pre-booked costs like hotels can be added up front as fixed costs."
              action={
                !isClosed && (
                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => setSheet({ kind: "add", fixed: true })}>
                      Add fixed cost
                    </Button>
                    <Button onClick={() => setSheet({ kind: "add" })}>Add expense</Button>
                  </div>
                )
              }
            />
          </Card>
        ) : groups.length === 0 ? (
          <Card>
            <EmptyState icon={<Search className="h-7 w-7" />} title="Nothing matches" body="Try a different filter or search." />
          </Card>
        ) : (
          groups.map(([day, items]) => {
            const dayNo = tripDayNumber(items[0].occurredAt, trip.startDate, tz);
            return (
              <section key={day}>
                <div className="mb-2 flex items-baseline justify-between px-1">
                  <h3 className="text-sm font-bold">
                    {dayNo >= 1 ? `Day ${dayNo}` : "Before the trip"} <span className="font-semibold text-muted">· {formatDay(items[0].occurredAt, tz)}</span>
                  </h3>
                  <span className="text-sm font-bold tabular text-muted">{formatMoney(items.reduce((s, e) => s + e.amountMinor, 0), currency)}</span>
                </div>
                <Card className="divide-y divide-line">
                  {items.map((e) => {
                    const meta = CATEGORY_META[e.category];
                    const p = memberById.get(e.paidBy);
                    const myShare = me ? e.sharesMinor[me.id] : undefined;
                    return (
                      <button
                        key={e.id}
                        type="button"
                        disabled={isClosed}
                        onClick={() => setSheet({ kind: "edit", expense: e })}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-canvas disabled:hover:bg-transparent"
                      >
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl" style={{ background: `${meta.color}18`, color: meta.color }}>
                          <meta.icon className="h-5 w-5" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate font-bold">{e.title}</span>
                            {e.isFixedCost && <Badge tone="brand">Fixed</Badge>}
                            {!!e.overrideIds?.length && (
                              <Badge tone="warn">
                                <ShieldCheck className="h-3 w-3" /> Override
                              </Badge>
                            )}
                          </span>
                          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
                            {p && <Avatar name={p.displayName} color={p.color} size={16} className="ring-0" />}
                            <span className="truncate">
                              {p?.displayName ?? "?"} paid · split {e.participants.length} way{e.participants.length === 1 ? "" : "s"}
                              {e.stopId && stopName.get(e.stopId) ? ` · ${stopName.get(e.stopId)}` : ""} · {formatInTz(e.occurredAt, tz, { hour: "numeric", minute: "2-digit" })}
                            </span>
                          </span>
                        </span>
                        <span className="text-right">
                          <span className="block font-extrabold tabular">{formatMoney(e.amountMinor, currency)}</span>
                          {myShare != null && <span className="block text-[11px] font-semibold text-muted tabular">you: {formatMoney(myShare, currency)}</span>}
                        </span>
                      </button>
                    );
                  })}
                </Card>
              </section>
            );
          })
        )}
      </div>

      {!isClosed && (
        <button
          type="button"
          onClick={() => setSheet({ kind: "add" })}
          className="no-print fixed bottom-20 right-4 z-30 grid h-14 w-14 place-items-center rounded-full bg-accent-500 text-white shadow-[var(--shadow-pop)] transition active:scale-95 md:hidden"
          aria-label="Add expense"
        >
          <Plus className="h-7 w-7" />
        </button>
      )}
      <ExpenseSheet mode={sheet} onClose={() => setSheet(null)} />
    </div>
  );
}
