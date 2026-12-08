"use client";

import { ArrowRight, CircleCheckBig, Handshake, Info, Undo2 } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Avatar, Badge, Button, Card, EmptyState } from "@/components/ui";
import { computeBalances, netMap } from "@/domain/balances";
import { formatMoney } from "@/domain/money";
import { rawDebtCount, settle, settlementKey } from "@/domain/settle";
import { formatDateTime } from "@/domain/time";
import { api, errorMessage } from "@/lib/client/api";
import { useTrip } from "./TripProvider";

export function SettlementPlan({ compact = false }: { compact?: boolean }) {
  const { members, expenses, memberById, currency, tripId, tz, me, trip } = useTrip();
  const [busy, setBusy] = useState<string | null>(null);
  const net = useMemo(() => netMap(computeBalances(members, expenses)), [members, expenses]);
  const plan = useMemo(() => settle(net), [net]);
  const raw = useMemo(() => rawDebtCount(expenses), [expenses]);
  const payments = expenses.filter((e) => e.kind === "settlement");

  async function markPaid(from: string, to: string, amountMinor: number) {
    const a = memberById.get(from)?.displayName;
    const b = memberById.get(to)?.displayName;
    if (!confirm(`Record that ${a} paid ${b} ${formatMoney(amountMinor, currency)}?`)) return;
    setBusy(`${from}-${to}`);
    try {
      // The suggestion's own balances (`net`) are bound into the key with the revision.
      const idempotencyKey = await settlementKey(from, to, amountMinor, trip.ledgerRev ?? 0, net);
      const r = await api<{ duplicate?: boolean }>(`/api/trips/${tripId}/settlements`, { body: { from, to, amountMinor, idempotencyKey } });
      if (r.duplicate) toast.message(`Already recorded: ${a} paid ${b}`);
      else toast.success(`Recorded: ${a} paid ${b}`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function undo(id: string) {
    setBusy(id);
    try {
      await api(`/api/trips/${tripId}/expenses/${id}?baseVersion=${payments.find((p) => p.id === id)?.version ?? 1}`, { method: "DELETE" });
      toast.success("Payment removed");
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold">
            <Handshake className="h-5 w-5 text-accent-500" /> Settle up
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {plan.transfers.length === 0
              ? "Nothing to settle."
              : `${raw} individual debt${raw === 1 ? "" : "s"} simplified to ${plan.transfers.length} payment${plan.transfers.length === 1 ? "" : "s"}.`}
          </p>
        </div>
        <Badge tone={plan.method === "exact" ? "pos" : "warn"}>{plan.label}</Badge>
      </div>

      {plan.transfers.length === 0 ? (
        <EmptyState icon={<CircleCheckBig className="h-7 w-7" />} title="Everyone is square" body={expenses.length ? "All balances are zero." : "Add expenses to see who owes whom."} />
      ) : (
        <ul className="mt-4 space-y-2">
          {plan.transfers.map((t) => {
            const a = memberById.get(t.from);
            const b = memberById.get(t.to);
            const key = `${t.from}-${t.to}`;
            const involvesMe = me && (t.from === me.id || t.to === me.id);
            return (
              <li key={key} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 ${involvesMe ? "border-brand-200 bg-brand-50/50" : "border-line"}`}>
                <div className="flex min-w-[13rem] flex-1 items-center gap-2">
                  <Avatar name={a?.displayName ?? "?"} color={a?.color} size={30} />
                  <span className="truncate font-bold">{a?.displayName}</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted" />
                  <Avatar name={b?.displayName ?? "?"} color={b?.color} size={30} />
                  <span className="truncate font-bold">{b?.displayName}</span>
                </div>
                <span className="text-lg font-extrabold tabular">{formatMoney(t.amountMinor, currency)}</span>
                {!compact && (
                  <Button size="sm" variant="outline" loading={busy === key} onClick={() => markPaid(t.from, t.to, t.amountMinor)}>
                    Mark as paid
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-4 flex items-start gap-1.5 text-xs text-muted">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {plan.method === "exact"
          ? "Minimum payments: we search every way to group people whose balances cancel out, so no plan with fewer payments exists."
          : "Simplified settlement: with more than 16 people owing or owed, we use the fast largest-debtor-pays-largest-creditor method (at most one payment fewer than the number of people)."}
      </p>

      {!compact && payments.length > 0 && (
        <div className="mt-5 border-t border-line pt-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Recorded payments</p>
          <ul className="mt-2 space-y-1.5">
            {payments.map((p) => (
              <li key={p.id} className="flex items-center gap-2 text-sm">
                <CircleCheckBig className="h-4 w-4 text-pos" />
                <span className="flex-1">
                  <b>{memberById.get(p.paidBy)?.displayName}</b> paid <b>{memberById.get(p.participants[0])?.displayName}</b> {formatMoney(p.amountMinor, currency)}
                  <span className="text-muted"> · {formatDateTime(p.occurredAt, tz)}</span>
                </span>
                <Button size="sm" variant="ghost" onClick={() => undo(p.id)} loading={busy === p.id} aria-label="Undo payment">
                  <Undo2 className="h-4 w-4" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
