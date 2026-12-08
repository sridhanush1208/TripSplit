"use client";

import { Download, Lock, Printer, Trophy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import { CATEGORY_META } from "@/components/icons";
import { SettlementPlan } from "@/components/trip/SettlementPlan";
import { useTrip } from "@/components/trip/TripProvider";
import { Button, Card, EmptyState } from "@/components/ui";
import { computeAnalytics } from "@/domain/analytics";
import { formatMoney, minorToDecimalString } from "@/domain/money";
import { formatDateTime } from "@/domain/time";
import { api, errorMessage } from "@/lib/client/api";
import { csvCell } from "@/lib/csv";

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p className="mt-1 text-xl font-extrabold tabular sm:text-2xl">{value}</p>
      {sub && <p className="text-[11px] font-semibold text-muted">{sub}</p>}
    </Card>
  );
}

export default function SummaryPage() {
  const { trip, members, expenses, tz, currency, isAdmin, isClosed, tripId, stops, memberById } = useTrip();
  const router = useRouter();
  const [closing, setClosing] = useState(false);
  const a = useMemo(() => computeAnalytics({ members, expenses, tz, startDate: trip.startDate, endDate: trip.endDate }), [members, expenses, tz, trip.startDate, trip.endDate]);
  const money = (m: number) => formatMoney(m, currency);
  const compact = (m: number) => formatMoney(m, currency, { compact: true });
  const toMajor = (m: number) => Number(minorToDecimalString(m, currency));

  const people = a.perPerson.map((p) => ({ name: memberById.get(p.memberId)?.displayName ?? "?", Paid: toMajor(p.paidMinor), Consumed: toMajor(p.consumedMinor), color: memberById.get(p.memberId)?.color }));
  const cats = a.byCategory.map((c) => ({ name: CATEGORY_META[c.category].label, value: toMajor(c.amountMinor), fill: CATEGORY_META[c.category].color, minor: c.amountMinor }));
  const startMs = Date.parse(`${trip.startDate}T00:00:00Z`);
  const days = a.byDay.map((d) => {
    const n = Math.round((Date.parse(`${d.day}T00:00:00Z`) - startMs) / 86400000) + 1;
    return { name: n >= 1 ? `Day ${n}` : "Before", Spent: toMajor(d.amountMinor), Cumulative: toMajor(d.cumulativeMinor) };
  });
  const stopName = new Map(stops.map((s) => [s.id, s.name]));
  const byStop = a.byStop
    .map((s) => ({ name: s.stopId ? (stopName.get(s.stopId) ?? "Removed stop") : "Not linked", Spent: toMajor(s.amountMinor) }))
    .sort((x, y) => y.Spent - x.Spent);
  const nights = Math.round((Date.parse(trip.endDate) - Date.parse(trip.startDate)) / 86400000) + 1;
  const topPayer = [...a.perPerson].sort((x, y) => y.paidMinor - x.paidMinor)[0];

  function exportCsv() {
    const header = ["Date", "Title", "Category", "Paid by", "Amount", "Split", ...members.map((m) => `Share: ${m.displayName}`)];
    const rows = expenses
      .filter((e) => e.kind === "expense")
      .slice()
      .reverse()
      .map((e) => [
        formatDateTime(e.occurredAt, tz),
        e.title,
        CATEGORY_META[e.category].label,
        memberById.get(e.paidBy)?.displayName ?? "",
        minorToDecimalString(e.amountMinor, currency),
        e.splitType,
        ...members.map((m) => (e.sharesMinor[m.id] != null ? minorToDecimalString(e.sharesMinor[m.id], currency) : "")),
      ]);
    const csv = [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${trip.name.replace(/\W+/g, "-")}-expenses.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold">{isClosed ? "Final trip summary" : "Trip summary (live preview)"}</h2>
          <p className="text-sm text-muted">{isClosed ? `Closed ${trip.closedAt ? formatDateTime(trip.closedAt, tz) : ""}. These numbers are final.` : "Numbers update as expenses are added. The Admin closes the trip to finalise."}</p>
        </div>
        <div className="no-print flex gap-2">
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!a.expenseCount}>
            <Download className="h-4 w-4" /> CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print / PDF
          </Button>
          {isAdmin && !isClosed && (
            <Button
              size="sm"
              variant="accent"
              loading={closing}
              onClick={async () => {
                if (!confirm("Close the trip? Expenses will be locked and everyone sees the final settlement.")) return;
                setClosing(true);
                try {
                  await api(`/api/trips/${tripId}`, { method: "PATCH", body: { status: "closed" } });
                  toast.success("Trip closed. Final settlement is ready.");
                  router.refresh();
                } catch (e) {
                  toast.error(errorMessage(e));
                } finally {
                  setClosing(false);
                }
              }}
            >
              <Lock className="h-4 w-4" /> Close trip
            </Button>
          )}
        </div>
      </div>

      {a.expenseCount === 0 ? (
        <Card>
          <EmptyState icon={<Trophy className="h-7 w-7" />} title="No spending yet" body="Once expenses are added you'll see totals, charts and the settlement plan here." />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Total trip cost" value={money(a.totalMinor)} sub={`${a.expenseCount} expenses`} />
            <Stat label="Average per person" value={money(Math.round(a.totalMinor / Math.max(1, members.length)))} sub={`${members.length} people`} />
            <Stat label="Per day" value={money(Math.round(a.totalMinor / Math.max(1, nights)))} sub={`${nights} day${nights === 1 ? "" : "s"}`} />
            <Stat label="Top payer" value={memberById.get(topPayer.memberId)?.displayName ?? "-"} sub={`paid ${money(topPayer.paidMinor)}`} />
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="p-5">
              <h3 className="font-bold">Paid vs consumed</h3>
              <p className="text-xs text-muted">What each person paid compared with their actual share.</p>
              <div className="mt-3 h-64">
                <ResponsiveContainer>
                  <BarChart data={people} margin={{ left: 0, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="#E7E7F0" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis tickLine={false} axisLine={false} fontSize={11} width={56} tickFormatter={(v: number) => compact(v * 100)} />
                    <Tooltip formatter={(v) => money(Math.round(Number(v) * 100))} cursor={{ fill: "#F6F6FB" }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Paid" fill="#2F2A8E" radius={[6, 6, 0, 0]} />
                    <Bar dataKey="Consumed" fill="#F7892B" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-muted">
                    <th className="py-1 font-semibold">Person</th>
                    <th className="py-1 text-right font-semibold">Paid</th>
                    <th className="py-1 text-right font-semibold">Consumed</th>
                    <th className="py-1 text-right font-semibold">Net</th>
                  </tr>
                </thead>
                <tbody className="tabular">
                  {a.perPerson.map((p) => (
                    <tr key={p.memberId} className="border-t border-line">
                      <td className="py-1.5 font-semibold">{memberById.get(p.memberId)?.displayName}</td>
                      <td className="py-1.5 text-right">{money(p.paidMinor)}</td>
                      <td className="py-1.5 text-right">{money(p.consumedMinor)}</td>
                      <td className={`py-1.5 text-right font-bold ${p.netMinor > 0 ? "text-pos" : p.netMinor < 0 ? "text-neg" : ""}`}>
                        {p.netMinor > 0 ? "+" : ""}
                        {money(p.netMinor)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>

            <Card className="p-5">
              <h3 className="font-bold">By category</h3>
              <div className="mt-2 grid items-center gap-4 sm:grid-cols-[1fr_1fr]">
                <div className="h-56">
                  <ResponsiveContainer>
                    <PieChart>
                      <Pie data={cats} dataKey="value" nameKey="name" innerRadius="58%" outerRadius="90%" paddingAngle={2} stroke="none" />
                      <Tooltip formatter={(v) => money(Math.round(Number(v) * 100))} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-2">
                  {cats
                    .slice()
                    .sort((x, y) => y.minor - x.minor)
                    .map((c) => (
                      <li key={c.name} className="flex items-center gap-2 text-sm">
                        <span className="h-3 w-3 rounded-full" style={{ background: c.fill }} />
                        <span className="flex-1 font-semibold">{c.name}</span>
                        <span className="font-bold tabular">{money(c.minor)}</span>
                        <span className="w-10 text-right text-xs text-muted">{Math.round((c.minor / a.totalMinor) * 100)}%</span>
                      </li>
                    ))}
                </ul>
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="font-bold">Day-wise spending</h3>
              <p className="text-xs text-muted">Bars show each day; the line is the running total.</p>
              <div className="mt-3 h-64">
                <ResponsiveContainer>
                  <ComposedChart data={days} margin={{ left: 0, right: 8 }}>
                    <CartesianGrid vertical={false} stroke="#E7E7F0" />
                    <XAxis dataKey="name" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis tickLine={false} axisLine={false} fontSize={11} width={56} tickFormatter={(v: number) => compact(v * 100)} />
                    <Tooltip formatter={(v) => money(Math.round(Number(v) * 100))} cursor={{ fill: "#F6F6FB" }} />
                    <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Spent" fill="#4F4FCF" radius={[6, 6, 0, 0]} />
                    <Line dataKey="Cumulative" stroke="#F7892B" strokeWidth={2.5} dot={false} type="monotone" />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-5">
              <h3 className="font-bold">Spending by stop</h3>
              <div className="mt-3 h-64">
                <ResponsiveContainer>
                  <BarChart data={byStop} layout="vertical" margin={{ left: 8, right: 16 }}>
                    <CartesianGrid horizontal={false} stroke="#E7E7F0" />
                    <XAxis type="number" tickLine={false} axisLine={false} fontSize={11} tickFormatter={(v: number) => compact(v * 100)} />
                    <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} fontSize={12} width={90} />
                    <Tooltip formatter={(v) => money(Math.round(Number(v) * 100))} cursor={{ fill: "#F6F6FB" }} />
                    <Bar dataKey="Spent" fill="#10B981" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          <SettlementPlan compact={false} />
        </>
      )}
    </div>
  );
}
