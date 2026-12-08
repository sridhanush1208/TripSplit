"use client";

import { Lock, ShieldCheck, Trash2, TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { CATEGORY_META } from "@/components/icons";
import { Avatar, Badge, Button, Chip, Field, Input, Segmented, Select, Sheet } from "@/components/ui";
import { defaultParticipants, ineligibleReason, orderMembers } from "@/domain/eligibility";
import { formatMoney, minorToDecimalString, parseToMinor } from "@/domain/money";
import { computeShares, sumShares } from "@/domain/split";
import { formatDateTime, resolveInputTime, toLocalInput } from "@/domain/time";
import { CATEGORIES, type Category, type SplitType } from "@/domain/types";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import type { ExpenseDoc } from "@/lib/types";
import { useTrip } from "./TripProvider";

export type ExpenseSheetMode = { kind: "add"; fixed?: boolean } | { kind: "edit"; expense: ExpenseDoc } | null;

const PLACEHOLDER: Record<Category, string> = {
  stay: "Hotel booking",
  food: "Dinner",
  transport: "Cab to the fort",
  activities: "Museum tickets",
  shopping: "Souvenirs",
  other: "Something else",
};

const SPLIT_LABEL: Record<SplitType, string> = { equal: "Equal", exact: "Exact", shares: "Shares", percent: "%" };

interface Draft {
  amount: string;
  title: string;
  category: Category;
  when: string;
  paidBy: string;
  splitType: SplitType;
  selected: string[];
  exact: Record<string, string>;
  shares: Record<string, string>;
  percent: Record<string, string>;
  isFixedCost: boolean;
  stopId: string;
}

export function ExpenseSheet({ mode, onClose }: { mode: ExpenseSheetMode; onClose: () => void }) {
  if (!mode) return null;
  return <ExpenseForm key={mode.kind === "edit" ? mode.expense.id : `add-${mode.fixed ? "fixed" : "x"}`} mode={mode} onClose={onClose} />;
}

function ExpenseForm({ mode, onClose }: { mode: NonNullable<ExpenseSheetMode>; onClose: () => void }) {
  const { tripId, members, me, isAdmin, tz, currency, stops, memberById } = useTrip();
  const fromExpense = (e: ExpenseDoc): Draft => ({
    amount: minorToDecimalString(e.amountMinor, currency).replace(/\.0+$/, ""),
    title: e.title,
    category: e.category,
    when: toLocalInput(e.occurredAt, tz),
    paidBy: e.paidBy,
    splitType: e.splitType,
    selected: e.participants,
    exact: Object.fromEntries(Object.entries(e.exactMinor ?? e.sharesMinor).map(([k, v]) => [k, minorToDecimalString(v, currency)])),
    shares: Object.fromEntries(Object.entries(e.shares ?? {}).map(([k, v]) => [k, String(v)])),
    percent: Object.fromEntries(Object.entries(e.percentBp ?? {}).map(([k, v]) => [k, String(v / 100)])),
    isFixedCost: !!e.isFixedCost,
    stopId: e.stopId ?? "",
  });

  // One id per draft: retrying a save whose response was lost returns the saved expense instead of adding it twice.
  const [requestId] = useState(() => crypto.randomUUID());
  // The exact time the form started from (seconds included). Kept while the "When" field is untouched.
  const [origin, setOrigin] = useState(() => {
    const ms = mode.kind === "edit" ? mode.expense.occurredAt : Date.now();
    return { ms, value: toLocalInput(ms, tz) };
  });
  const [d, setD] = useState<Draft>(() => {
    if (mode.kind === "edit") return fromExpense(mode.expense);
    const now = origin.ms;
    const lastPayer = localStorage.getItem(`ts:lastPayer:${tripId}`);
    const lastCat = localStorage.getItem(`ts:lastCat:${tripId}`) as Category | null;
    return {
      amount: "",
      title: "",
      category: mode.fixed ? "stay" : lastCat && CATEGORIES.includes(lastCat) ? lastCat : "food",
      when: toLocalInput(now, tz),
      paidBy: lastPayer && memberById.has(lastPayer) ? lastPayer : (me?.id ?? members[0]?.id ?? ""),
      splitType: "equal",
      selected: defaultParticipants(members, now),
      exact: {},
      shares: {},
      percent: {},
      isFixedCost: !!mode.fixed,
      stopId: "",
    };
  });
  // Once the user edits the split by hand, changing the date no longer re-picks people.
  const [touched, setTouched] = useState(mode.kind === "edit");
  const [baseVersion, setBaseVersion] = useState(mode.kind === "edit" ? mode.expense.version : 1);
  const [conflict, setConflict] = useState<ExpenseDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const occurredAt = resolveInputTime(d.when, tz, origin);
  const amountMinor = parseToMinor(d.amount, currency);

  const ordered = useMemo(() => orderMembers(members.filter((m) => d.selected.includes(m.id))).map((m) => m.id), [d, members]);

  const preview = useMemo(() => {
    if (!amountMinor || ordered.length === 0) return null;
    const exactMinor: Record<string, number> = {};
    for (const id of ordered) exactMinor[id] = parseToMinor(d.exact[id] || "0", currency) ?? -1;
    const shares: Record<string, number> = {};
    for (const id of ordered) shares[id] = Number.parseInt(d.shares[id] || "1", 10);
    const percentBp: Record<string, number> = {};
    for (const id of ordered) percentBp[id] = Math.round(Number.parseFloat(d.percent[id] || "0") * 100);
    return { res: computeShares({ amountMinor, splitType: d.splitType, participants: ordered, exactMinor, shares, percentBp }), exactMinor, shares, percentBp };
  }, [d, amountMinor, ordered, currency]);

  const set = (patch: Partial<Draft>) => setD({ ...d, ...patch });
  const toggle = (id: string) => {
    setTouched(true);
    set({ selected: d.selected.includes(id) ? d.selected.filter((x) => x !== id) : [...d.selected, id] });
  };

  const exactSum = preview ? Object.values(preview.exactMinor).reduce((s, v) => s + Math.max(v, 0), 0) : 0;
  const percentSum = preview ? Object.values(preview.percentBp).reduce((s, v) => s + v, 0) : 0;
  const previousOverrides = mode.kind === "edit" ? (mode.expense.overrideIds ?? []) : [];

  async function save() {

    setError(null);
    if (!amountMinor) return setError("Enter an amount greater than zero");
    if (!d.title.trim()) return setError("Add a short title");
    if (Number.isNaN(occurredAt)) return setError("Pick a date and time");
    if (ordered.length === 0) return setError("Pick at least one person to split with");
    if (preview && !preview.res.ok) return setError(splitError(preview.res.error));
    const body = {
      title: d.title.trim(),
      amountMinor,
      category: d.category,
      occurredAt,
      paidBy: d.paidBy,
      splitType: d.splitType,
      participants: ordered,
      exactMinor: d.splitType === "exact" ? preview?.exactMinor : undefined,
      shares: d.splitType === "shares" ? preview?.shares : undefined,
      percentBp: d.splitType === "percent" ? preview?.percentBp : undefined,
      isFixedCost: d.isFixedCost,
      stopId: d.stopId || null,
    };
    setBusy(true);
    try {
      if (mode.kind === "add") {
        const res = await api<{ duplicate?: boolean; deleted?: boolean }>(`/api/trips/${tripId}/expenses`, { body: { ...body, requestId } });
        localStorage.setItem(`ts:lastPayer:${tripId}`, d.paidBy);
        localStorage.setItem(`ts:lastCat:${tripId}`, d.category);
        if (res?.deleted) toast.info(`${d.title.trim()} was saved earlier and has since been deleted · not added again`);
        else if (res?.duplicate) toast.success(`${d.title.trim()} was already saved · nothing added twice`);
        else toast.success(`Added ${d.title.trim()} · ${formatMoney(amountMinor, currency)}`);
      } else {
        await api(`/api/trips/${tripId}/expenses/${mode.expense.id}`, { method: "PATCH", body: { ...body, baseVersion } });
        toast.success("Expense updated");
      }
      onClose();
    } catch (e) {
      if (mode.kind === "edit" && e instanceof ApiError && e.status === 409 && (e.data as { latest?: ExpenseDoc })?.latest) setConflict((e.data as { latest: ExpenseDoc }).latest);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (mode.kind !== "edit") return;
    if (!confirm(`Delete “${mode.expense.title}”? Balances will be recalculated for everyone.`)) return;
    setBusy(true);
    try {
      await api(`/api/trips/${tripId}/expenses/${mode.expense.id}?baseVersion=${baseVersion}`, { method: "DELETE" });
      toast.success("Expense deleted");
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.data as { latest?: ExpenseDoc })?.latest) setConflict((e.data as { latest: ExpenseDoc }).latest);
      else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function splitError(code: string) {
    const m = /^EXACT_(SHORT|OVER):(\d+)$/.exec(code);
    if (m) return m[1] === "SHORT" ? `${formatMoney(Number(m[2]), currency)} left to assign` : `${formatMoney(Number(m[2]), currency)} too much assigned`;
    return code;
  }

  return (
    <Sheet
      open
      onClose={onClose}
      wide
      title={mode.kind === "add" ? (d.isFixedCost ? "Add a fixed cost" : "Add an expense") : "Edit expense"}
      footer={
        <div className="flex items-center gap-2">
          {mode.kind === "edit" && (
            <Button variant="danger" size="icon" onClick={remove} aria-label="Delete expense" disabled={busy}>
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
          <div className="min-w-0 flex-1 truncate text-sm font-semibold text-muted">
            {amountMinor ? (
              <>
                {formatMoney(amountMinor, currency)} · {ordered.length} {ordered.length === 1 ? "person" : "people"}
              </>
            ) : (
              "Enter an amount"
            )}
          </div>
          <Button onClick={save} loading={busy} size="lg">
            {mode.kind === "add" ? "Add" : "Save"}
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {conflict && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-bold text-amber-800">
              <TriangleAlert className="h-4 w-4" /> Someone else saved this expense while you were editing
            </p>
            <p className="mt-1 text-amber-900">
              Latest saved: <b>{conflict.title}</b> · {formatMoney(conflict.amountMinor, currency)} paid by {memberById.get(conflict.paidBy)?.displayName} · split among{" "}
              {conflict.participants.map((id) => memberById.get(id)?.displayName).join(", ")} · {formatDateTime(conflict.occurredAt, tz)}
            </p>
            <p className="mt-1 text-xs text-amber-800">Your draft is kept below. Nothing has been overwritten.</p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setD(fromExpense(conflict));
                  setOrigin({ ms: conflict.occurredAt, value: toLocalInput(conflict.occurredAt, tz) });
                  setBaseVersion(conflict.version);
                  setConflict(null);
                }}
              >
                Use their version
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setBaseVersion(conflict.version);
                  setConflict(null);
                  toast.message("Your draft will replace their version when you save.");
                }}
              >
                Keep my draft
              </Button>
            </div>
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-[1fr_1.4fr]">
          <Field label={`Amount (${currency})`} htmlFor="amt">
            <Input
              id="amt"
              inputMode="decimal"
              autoFocus={mode.kind === "add"}
              value={d.amount}
              onChange={(e) => set({ amount: e.target.value })}
              placeholder="0"
              className="h-14 text-2xl font-extrabold tabular"
            />
          </Field>
          <Field label="What was it?" htmlFor="title">
            <Input id="title" value={d.title} onChange={(e) => set({ title: e.target.value })} placeholder={PLACEHOLDER[d.category]} maxLength={80} className="h-14" />
          </Field>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Category</p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
            {CATEGORIES.map((c) => {
              const meta = CATEGORY_META[c];
              return (
                <Chip key={c} active={d.category === c} onClick={() => set({ category: c })}>
                  <meta.icon className="h-4 w-4" /> {meta.label}
                </Chip>
              );
            })}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Paid by</p>
          <div className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1">
            {members.map((m) => (
              <Chip key={m.id} active={d.paidBy === m.id} onClick={() => set({ paidBy: m.id })}>
                <Avatar name={m.displayName} color={m.color} size={20} className="ring-0" /> {m.displayName}
                {m.id === me?.id && " (you)"}
              </Chip>
            ))}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="When" htmlFor="when" hint={`Decides who was on the trip (${tz})`}>
            <Input id="when" type="datetime-local" value={d.when} onChange={(e) => {
                const when = e.target.value;
                const at = resolveInputTime(when, tz, origin);
                set(touched || Number.isNaN(at) ? { when } : { when, selected: defaultParticipants(members, at) });
              }}
            />
          </Field>
          <Field label="Stop (optional)" htmlFor="stop">
            <Select id="stop" value={d.stopId} onChange={(e) => set({ stopId: e.target.value })}>
              <option value="">Not linked to a stop</option>
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-3">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-brand-600" checked={d.isFixedCost} onChange={(e) => set({ isFixedCost: e.target.checked })} />
          <span className="text-sm">
            <span className="font-semibold">Fixed / pre-booked cost</span>
            <span className="block text-muted">Hotel, cab, rental or tickets known in advance. Pick exactly who must pay below.</span>
          </span>
        </label>

        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">Split</p>
            <Segmented value={d.splitType} onChange={(v) => set({ splitType: v })} options={(Object.keys(SPLIT_LABEL) as SplitType[]).map((v) => ({ value: v, label: SPLIT_LABEL[v] }))} className="w-64" />
          </div>
          <div className="mb-2 flex gap-2 text-xs">
            <button
              type="button"
              className="font-bold text-brand-600 hover:underline"
              onClick={() => {
                setTouched(true);
                set({ selected: defaultParticipants(members, occurredAt) });
              }}
            >
              Everyone on the trip then
            </button>
            <span className="text-line">|</span>
            <button
              type="button"
              className="font-bold text-brand-600 hover:underline"
              onClick={() => {
                setTouched(true);
                set({ selected: [d.paidBy] });
              }}
            >
              Only the payer
            </button>
          </div>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {members.map((m) => {
              const reason = Number.isNaN(occurredAt) ? null : ineligibleReason(m, occurredAt);
              const checked = d.selected.includes(m.id);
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
                  {checked && d.splitType === "exact" && (
                    <Input
                      inputMode="decimal"
                      aria-label={`Exact amount for ${m.displayName}`}
                      className="h-9 w-28 text-right tabular"
                      value={d.exact[m.id] ?? ""}
                      placeholder="0"
                      onChange={(e) => set({ exact: { ...d.exact, [m.id]: e.target.value } })}
                    />
                  )}
                  {checked && d.splitType === "shares" && (
                    <Input
                      inputMode="numeric"
                      aria-label={`Shares for ${m.displayName}`}
                      className="h-9 w-16 text-center tabular"
                      value={d.shares[m.id] ?? "1"}
                      onChange={(e) => set({ shares: { ...d.shares, [m.id]: e.target.value.replace(/\D/g, "") } })}
                    />
                  )}
                  {checked && d.splitType === "percent" && (
                    <div className="relative">
                      <Input
                        inputMode="decimal"
                        aria-label={`Percent for ${m.displayName}`}
                        className="h-9 w-20 pr-6 text-right tabular"
                        value={d.percent[m.id] ?? ""}
                        placeholder="0"
                        onChange={(e) => set({ percent: { ...d.percent, [m.id]: e.target.value } })}
                      />
                      <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted">%</span>
                    </div>
                  )}
                  {checked && d.splitType !== "exact" && (
                    <span className="w-20 text-right text-sm font-bold tabular text-ink">{share != null ? formatMoney(share, currency) : "–"}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {amountMinor && d.splitType === "exact" && (
            <p className={cn("mt-2 text-sm font-semibold", exactSum === amountMinor ? "text-pos" : "text-neg")}>
              {exactSum === amountMinor ? "✓ Adds up exactly" : exactSum < amountMinor ? `${formatMoney(amountMinor - exactSum, currency)} left to assign` : `${formatMoney(exactSum - amountMinor, currency)} too much`}
            </p>
          )}
          {amountMinor && d.splitType === "percent" && (
            <p className={cn("mt-2 text-sm font-semibold", percentSum === 10000 ? "text-pos" : "text-neg")}>{percentSum === 10000 ? "✓ 100%" : `${(percentSum / 100).toFixed(2)}% of 100%`}</p>
          )}
          {preview?.res.ok && d.splitType !== "exact" && (
            <p className="mt-2 text-xs text-muted">
              Shares add up to exactly {formatMoney(sumShares(preview.res.value), currency)}; any leftover paisa is assigned in join order.
            </p>
          )}
        </div>
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-700">{error}</p>}
      </div>
    </Sheet>
  );
}
