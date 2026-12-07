"use client";

import { Crown, History, Lock, LockOpen, QrCode, Settings, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { InviteSheet } from "@/components/trip/InviteSheet";
import { MemberSheet } from "@/components/trip/MemberSheet";
import { useTrip } from "@/components/trip/TripProvider";
import { Avatar, Badge, Button, Card, Field, Input, Sheet } from "@/components/ui";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/domain/time";
import { api, errorMessage } from "@/lib/client/api";
import type { MemberDoc } from "@/lib/types";

function timeAgo(ms: number) {
  const s = Math.max(1, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function AddPersonSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { tripId, tz } = useTrip();
  const [name, setName] = useState("");
  const [joined, setJoined] = useState(() => toLocalInput(Date.now(), tz));
  const [busy, setBusy] = useState(false);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Add someone without the app"
      footer={
        <Button
          className="w-full"
          loading={busy}
          disabled={!name.trim()}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/trips/${tripId}/members`, { body: { displayName: name.trim(), joinedAt: fromLocalInput(joined, tz) } });
              toast.success(`${name.trim()} added`);
              setName("");
              onClose();
            } catch (e) {
              toast.error(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Add person
        </Button>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">For friends who won&apos;t use TripSplit themselves. You can still record what they pay and owe.</p>
        <Field label="Name" htmlFor="pn">
          <Input id="pn" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
        </Field>
        <Field label="Joined the trip at" htmlFor="pj">
          <Input id="pj" type="datetime-local" value={joined} onChange={(e) => setJoined(e.target.value)} />
        </Field>
      </div>
    </Sheet>
  );
}

function SettingsCard() {
  const { trip, tripId, isAdmin } = useTrip();
  const router = useRouter();
  const [name, setName] = useState(trip.name);
  const [start, setStart] = useState(trip.startDate);
  const [end, setEnd] = useState(trip.endDate);
  const [busy, setBusy] = useState<string | null>(null);
  if (!isAdmin) return null;
  const dirty = name !== trip.name || start !== trip.startDate || end !== trip.endDate;
  const closed = trip.status === "closed";

  async function patch(body: Record<string, unknown>, what: string, msg: string) {
    setBusy(what);
    try {
      await api(`/api/trips/${tripId}`, { method: "PATCH", body });
      toast.success(msg);
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="p-5">
      <h2 className="flex items-center gap-2 text-base font-bold">
        <Settings className="h-5 w-5 text-brand-600" /> Trip settings
        <Badge tone="brand">Admin</Badge>
      </h2>
      <div className="mt-4 space-y-3">
        <Field label="Trip name" htmlFor="tn">
          <Input id="tn" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Start" htmlFor="ts">
            <Input id="ts" type="date" value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="End" htmlFor="te">
            <Input id="te" type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-muted">Base currency: {trip.baseCurrency}</p>
        {dirty && (
          <Button size="sm" loading={busy === "save"} onClick={() => patch({ name: name.trim(), startDate: start, endDate: end }, "save", "Trip updated")}>
            Save changes
          </Button>
        )}
      </div>
      <div className="mt-5 rounded-2xl border border-line bg-canvas p-4">
        {closed ? (
          <>
            <p className="font-bold">This trip is closed</p>
            <p className="mt-0.5 text-sm text-muted">Expenses and the route are locked. Reopen to make changes.</p>
            <Button size="sm" variant="outline" className="mt-3" loading={busy === "status"} onClick={() => patch({ status: "active" }, "status", "Trip reopened")}>
              <LockOpen className="h-4 w-4" /> Reopen trip
            </Button>
          </>
        ) : (
          <>
            <p className="font-bold">Close the trip</p>
            <p className="mt-0.5 text-sm text-muted">Locks expenses and generates the final analysis and settlement for everyone.</p>
            <Button
              size="sm"
              variant="accent"
              className="mt-3"
              loading={busy === "status"}
              onClick={async () => {
                if (!confirm("Close the trip? Everyone will see the final settlement. You can reopen it later.")) return;
                if (await patch({ status: "closed" }, "status", "Trip closed. Here's the final summary.")) router.push(`/trips/${tripId}/summary`);
              }}
            >
              <Lock className="h-4 w-4" /> Close trip & settle
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

export default function PeoplePage() {
  const { members, me, isAdmin, tz, activity, trip, isClosed } = useTrip();
  const [editing, setEditing] = useState<MemberDoc | null>(null);
  const [invite, setInvite] = useState(false);
  const [adding, setAdding] = useState(false);
  const [now] = useState(() => Date.now());

  return (
    <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-5">
        <Card className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-bold">People · {members.length}</h2>
            <div className="flex gap-2">
              {isAdmin && !isClosed && (
                <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
                  <UserPlus className="h-4 w-4" /> Add
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => setInvite(true)}>
                <QrCode className="h-4 w-4" /> Invite
              </Button>
            </div>
          </div>
          <ul className="mt-3 divide-y divide-line">
            {members.map((m) => (
              <li key={m.id}>
                <button type="button" onClick={() => setEditing(m)} className="flex w-full items-center gap-3 py-3 text-left">
                  <Avatar name={m.displayName} color={m.color} size={38} />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-1.5 font-bold">
                      {m.displayName}
                      {m.id === me?.id && <span className="text-xs font-semibold text-muted">(you)</span>}
                      {m.role === "admin" && (
                        <Badge tone="brand">
                          <Crown className="h-3 w-3" /> Admin
                        </Badge>
                      )}
                      {!m.uid && <Badge>No app</Badge>}
                      {m.leftAt && m.leftAt <= now ? <Badge tone="neg">Left</Badge> : m.leftAt ? <Badge tone="warn">Leaving</Badge> : null}
                    </p>
                    <p className="text-xs text-muted">
                      Joined {formatDateTime(m.joinedAt, tz)}
                      {m.leftAt ? ` · left ${formatDateTime(m.leftAt, tz)}` : ""}
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-brand-600">{isAdmin || m.id === me?.id ? "Edit" : "View"}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted">Join code <b className="font-mono tracking-wider text-ink">{trip.joinCode}</b> · people are only charged for expenses between their join and leave times, unless an Admin includes them.</p>
        </Card>
        <SettingsCard />
      </div>
      <Card className="h-fit p-5">
        <h2 className="flex items-center gap-2 text-base font-bold">
          <History className="h-5 w-5 text-brand-600" /> Activity
        </h2>
        {activity.length === 0 ? (
          <p className="mt-3 text-sm text-muted">Changes made by anyone in the group will show up here.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {activity.map((a) => (
              <li key={a.id} className="flex gap-3 text-sm">
                <Avatar name={a.actorName} size={26} color={members.find((m) => m.displayName === a.actorName)?.color ?? "#94A3B8"} />
                <p className="min-w-0 flex-1">
                  <b>{a.actorName}</b> {a.text}
                  <span className="block text-xs text-muted">{timeAgo(a.at)}</span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <MemberSheet member={editing} onClose={() => setEditing(null)} />
      <InviteSheet open={invite} onClose={() => setInvite(false)} />
      <AddPersonSheet open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
