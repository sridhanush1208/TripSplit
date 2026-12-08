"use client";

import { TriangleAlert } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button, Field, Input, Segmented, Sheet } from "@/components/ui";
import { isEligible } from "@/domain/eligibility";
import { formatMoney } from "@/domain/money";
import { formatDateTime, fromLocalInput, resolveInputTime, toLocalInput } from "@/domain/time";
import { api, errorMessage } from "@/lib/client/api";
import type { MemberDoc } from "@/lib/types";
import { useTrip } from "./TripProvider";

export function MemberSheet({ member, onClose }: { member: MemberDoc | null; onClose: () => void }) {
  if (!member) return null;
  return <MemberForm key={member.id} member={member} onClose={onClose} />;
}

function MemberForm({ member, onClose }: { member: MemberDoc; onClose: () => void }) {
  const { tripId, tz, isAdmin, me, expenses, currency, trip } = useTrip();
  const [name, setName] = useState(member.displayName);
  const [joined, setJoined] = useState(toLocalInput(member.joinedAt, tz));
  const [left, setLeft] = useState(member.leftAt ? toLocalInput(member.leftAt, tz) : "");
  // The exact leave time behind the "Left" field (saved value, or the instant "Mark as left now" was pressed).
  const [leftOrigin, setLeftOrigin] = useState(() => (member.leftAt != null ? { value: toLocalInput(member.leftAt, tz), ms: member.leftAt } : null));
  const [role, setRole] = useState<"admin" | "member">(member.role);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Untouched fields keep the exact saved time (seconds included) instead of rounding to the minute.
  const joinedAt = joined ? resolveInputTime(joined, tz, { value: toLocalInput(member.joinedAt, tz), ms: member.joinedAt }) : member.joinedAt;
  const leftAt = left ? (leftOrigin ? resolveInputTime(left, tz, leftOrigin) : fromLocalInput(left, tz)) : null;

  // Saved expenses that include this person outside their (new) membership window.
  const affected = useMemo(
    () =>
      expenses.filter(
        (e) => e.kind === "expense" && e.participants.includes(member.id) && !(e.overrideIds ?? []).includes(member.id) && !isEligible({ joinedAt, leftAt }, e.occurredAt),
      ),
    [member, expenses, joinedAt, leftAt],
  );

  const isSelf = member.id === me?.id;
  const canEditName = isSelf || isAdmin;

  async function save() {
    if (!member) return;
    setError(null);
    if (leftAt != null && leftAt <= joinedAt) return setError("Leave time must be after the join time");
    const body: Record<string, unknown> = {};
    if (name.trim() && name.trim() !== member.displayName) body.displayName = name.trim();
    if (isAdmin) {
      if (joinedAt !== member.joinedAt) body.joinedAt = joinedAt;
      if (leftAt !== (member.leftAt ?? null)) body.leftAt = leftAt;
      if (role !== member.role) body.role = role;
    }
    if (!Object.keys(body).length) return onClose();
    setBusy(true);
    try {
      await api(`/api/trips/${tripId}/members/${member.id}`, { method: "PATCH", body });
      toast.success(`${name.trim() || member.displayName} updated`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={isSelf ? "Your profile" : member.displayName}
      footer={
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" onClick={save} loading={busy}>
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <Field label="Name in this trip" htmlFor="mn">
          <Input id="mn" value={name} disabled={!canEditName} onChange={(e) => setName(e.target.value)} maxLength={40} />
        </Field>
        {isAdmin ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Joined" htmlFor="mj">
                <Input id="mj" type="datetime-local" value={joined} onChange={(e) => setJoined(e.target.value)} disabled={trip.status === "closed"} />
              </Field>
              <Field label="Left" htmlFor="ml" hint={left ? undefined : "Still on the trip"}>
                <Input id="ml" type="datetime-local" value={left} min={joined} onChange={(e) => setLeft(e.target.value)} disabled={trip.status === "closed"} />
              </Field>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => {
                  // Keep the exact instant (seconds included) until the Admin edits the field by hand.
                  const now = Date.now();
                  const value = toLocalInput(now, tz);
                  setLeft(value);
                  setLeftOrigin({ value, ms: now });
                }} disabled={trip.status === "closed"}>
                Mark as left now
              </Button>
              {left && (
                <Button size="sm" variant="ghost" onClick={() => setLeft("")}>
                  Still on the trip
                </Button>
              )}
            </div>
            <p className="text-xs text-muted">New expenses only include people within their join and leave times. Existing expenses keep their saved shares.</p>
            {affected.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
                <p className="flex items-center gap-1.5 font-bold text-amber-800">
                  <TriangleAlert className="h-4 w-4" /> {affected.length} saved expense{affected.length === 1 ? "" : "s"} still include {member.displayName} outside these times
                </p>
                <ul className="mt-1 space-y-0.5 text-amber-900">
                  {affected.slice(0, 6).map((e) => (
                    <li key={e.id}>
                      • {e.title} · {formatDateTime(e.occurredAt, tz)} · share {formatMoney(e.sharesMinor[member.id] ?? 0, currency)}
                    </li>
                  ))}
                </ul>
                <p className="mt-1 text-xs text-amber-800">Their shares won&apos;t change automatically. Open them in Expenses if they should be re-split.</p>
              </div>
            )}
            {member.uid && (
              <div>
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Role</p>
                <Segmented
                  value={role}
                  onChange={setRole}
                  options={[
                    { value: "member", label: "Member" },
                    { value: "admin", label: "Trip Admin" },
                  ]}
                />
              </div>
            )}
          </>
        ) : (
          <p className="rounded-xl bg-canvas p-3 text-sm text-muted">
            Joined {formatDateTime(member.joinedAt, tz)}
            {member.leftAt ? ` · left ${formatDateTime(member.leftAt, tz)}` : ""}. Only a Trip Admin can change roles and join/leave times.
          </p>
        )}
        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
      </div>
    </Sheet>
  );
}
