import { Lock, ShieldCheck } from "lucide-react";
import { Avatar, Badge, Input, Segmented } from "@/components/ui";
import { defaultParticipants, ineligibleReason } from "@/domain/eligibility";
import { formatMoney } from "@/domain/money";
import { sumShares, type Result } from "@/domain/split";
import { formatDateTime } from "@/domain/time";
import type { SplitType } from "@/domain/types";
import { cn } from "@/lib/cn";
import { useTrip } from "./TripProvider";

const SPLIT_LABEL: Record<SplitType, string> = { equal: "Equal", exact: "Exact", shares: "Shares", percent: "%" };

export interface ExpenseSplitDraft {
  paidBy: string;
  splitType: SplitType;
  selected: string[];
  exact: Record<string, string>;
  shares: Record<string, string>;
  percent: Record<string, string>;
}

interface ExpenseSplitPreview {
  res: Result<Record<string, number>>;
  exactMinor: Record<string, number>;
  percentBp: Record<string, number>;
}

interface ExpenseSplitEditorProps {
  draft: ExpenseSplitDraft;
  amountMinor: number | null;
  occurredAt: number;
  previousOverrides: string[];
  preview: ExpenseSplitPreview | null;
  onChange: (patch: Partial<ExpenseSplitDraft>) => void;
  onSelect: (selected: string[]) => void;
}

export function ExpenseSplitEditor({ draft, amountMinor, occurredAt, previousOverrides, preview, onChange, onSelect }: ExpenseSplitEditorProps) {
  const { members, me, isAdmin, tz, currency } = useTrip();
  const exactSum = preview ? Object.values(preview.exactMinor).reduce((sum, value) => sum + Math.max(value, 0), 0) : 0;
  const percentSum = preview ? Object.values(preview.percentBp).reduce((sum, value) => sum + value, 0) : 0;

  function toggle(id: string) {
    const { selected } = draft;
    onSelect(selected.includes(id) ? selected.filter((personId) => personId !== id) : [...selected, id]);
  }

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Split</p>
        <Segmented value={draft.splitType} onChange={(v) => onChange({ splitType: v })} options={(Object.keys(SPLIT_LABEL) as SplitType[]).map((v) => ({ value: v, label: SPLIT_LABEL[v] }))} className="w-64" />
      </div>
      <div className="mb-2 flex gap-2 text-xs">
        <button
          type="button"
          className="font-bold text-brand-600 hover:underline"
          onClick={() => onSelect(defaultParticipants(members, occurredAt))}
        >
          Everyone on the trip then
        </button>
        <span className="text-line">|</span>
        <button
          type="button"
          className="font-bold text-brand-600 hover:underline"
          onClick={() => onSelect([draft.paidBy])}
        >
          Only the payer
        </button>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {members.map((m) => {
          const reason = Number.isNaN(occurredAt) ? null : ineligibleReason(m, occurredAt);
          const checked = draft.selected.includes(m.id);
          const locked = !!reason && !isAdmin && !checked && !previousOverrides.includes(m.id);
          const share = preview?.res.ok ? preview.res.value[m.id] : undefined;
          return (
            <li key={m.id} className={cn("flex items-center gap-3 px-3 py-2.5", locked && "bg-canvas")}>
              <input
                type="checkbox"
                aria-label={`Include ${m.displayName}`}
                className="h-5 w-5 shrink-0 accent-brand-600"
                checked={checked}
                disabled={locked}
                onChange={() => toggle(m.id)}
              />
              <Avatar name={m.displayName} color={m.color} size={28} className="ring-0" />
              <div className="min-w-0 flex-1">
                <p className={cn("truncate text-sm font-semibold", locked && "text-muted")}>
                  {m.displayName}
                  {m.id === me?.id && <span className="font-normal text-muted"> (you)</span>}
                </p>
                {reason && (
                  <p className="flex flex-wrap items-center gap-1 text-[11px] font-semibold text-muted">
                    {locked && <Lock className="h-3 w-3" />}
                    {reason === "not-joined-yet" ? `Joined ${formatDateTime(m.joinedAt, tz)}` : `Left ${formatDateTime(m.leftAt!, tz)}`}
                    {checked && (
                      <Badge tone="warn">
                        <ShieldCheck className="h-3 w-3" /> Admin override
                      </Badge>
                    )}
                    {locked && " · only an Admin can include them"}
                  </p>
                )}
              </div>
              {checked && draft.splitType === "exact" && (
                <Input
                  inputMode="decimal"
                  aria-label={`Exact amount for ${m.displayName}`}
                  className="h-9 w-28 text-right tabular"
                  value={draft.exact[m.id] ?? ""}
                  placeholder="0"
                  onChange={(e) => onChange({ exact: { ...draft.exact, [m.id]: e.target.value } })}
                />
              )}
              {checked && draft.splitType === "shares" && (
                <Input
                  inputMode="numeric"
                  aria-label={`Shares for ${m.displayName}`}
                  className="h-9 w-16 text-center tabular"
                  value={draft.shares[m.id] ?? "1"}
                  onChange={(e) => onChange({ shares: { ...draft.shares, [m.id]: e.target.value.replace(/\D/g, "") } })}
                />
              )}
              {checked && draft.splitType === "percent" && (
                <div className="relative">
                  <Input
                    inputMode="decimal"
                    aria-label={`Percent for ${m.displayName}`}
                    className="h-9 w-20 pr-6 text-right tabular"
                    value={draft.percent[m.id] ?? ""}
                    placeholder="0"
                    onChange={(e) => onChange({ percent: { ...draft.percent, [m.id]: e.target.value } })}
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">%</span>
                </div>
              )}
              {checked && draft.splitType !== "exact" && (
                <span className="w-20 text-right text-sm font-bold tabular text-ink">{share != null ? formatMoney(share, currency) : "–"}</span>
              )}
            </li>
          );
        })}
      </ul>
      {amountMinor && draft.splitType === "exact" && (
        <p className={cn("mt-2 text-sm font-semibold", exactSum === amountMinor ? "text-pos" : "text-neg")}>
          {exactSum === amountMinor ? "✓ Adds up exactly" : exactSum < amountMinor ? `${formatMoney(amountMinor - exactSum, currency)} left to assign` : `${formatMoney(exactSum - amountMinor, currency)} too much`}
        </p>
      )}
      {amountMinor && draft.splitType === "percent" && (
        <p className={cn("mt-2 text-sm font-semibold", percentSum === 10000 ? "text-pos" : "text-neg")}>{percentSum === 10000 ? "✓ 100%" : `${(percentSum / 100).toFixed(2)}% of 100%`}</p>
      )}
      {preview?.res.ok && draft.splitType !== "exact" && (
        <p className="mt-2 text-xs text-muted">
          Shares add up to exactly {formatMoney(sumShares(preview.res.value), currency)}; any leftover paisa is assigned in join order.
        </p>
      )}
    </div>
  );
}
