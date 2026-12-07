"use client";

import { TriangleAlert } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PlaceInput, type Place } from "@/components/PlaceInput";
import { Button, Field, Input, Sheet, Textarea } from "@/components/ui";
import { formatDateTime, fromLocalInput, toLocalInput } from "@/domain/time";
import { api, ApiError, errorMessage } from "@/lib/client/api";
import type { StopDoc } from "@/lib/types";
import { useTrip } from "./TripProvider";

export type StopSheetMode = { kind: "add"; afterStopId: string | null; label: string } | { kind: "edit"; stop: StopDoc } | null;

export function StopSheet({ mode, onClose }: { mode: StopSheetMode; onClose: () => void }) {
  if (!mode) return null;
  return <StopForm key={mode.kind === "edit" ? mode.stop.id : `add-${mode.afterStopId}`} mode={mode} onClose={onClose} />;
}

function StopForm({ mode, onClose }: { mode: NonNullable<StopSheetMode>; onClose: () => void }) {
  const { tripId, tz, stops } = useTrip();
  const initial = mode.kind === "edit" ? mode.stop : null;
  const [place, setPlace] = useState<Place>({ name: initial?.name ?? "", lat: initial?.lat ?? null, lng: initial?.lng ?? null });
  const [arrival, setArrival] = useState(initial?.arrivalAt ? toLocalInput(initial.arrivalAt, tz) : "");
  const [departure, setDeparture] = useState(initial?.departureAt ? toLocalInput(initial.departureAt, tz) : "");
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [baseVersion, setBaseVersion] = useState(initial?.version ?? 1);
  const [conflict, setConflict] = useState<StopDoc | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = (s: StopDoc) => {
    setPlace({ name: s.name, lat: s.lat ?? null, lng: s.lng ?? null });
    setArrival(s.arrivalAt ? toLocalInput(s.arrivalAt, tz) : "");
    setDeparture(s.departureAt ? toLocalInput(s.departureAt, tz) : "");
    setNotes(s.notes ?? "");
    setBaseVersion(s.version);
  };

  async function save() {
    if (!place.name.trim()) {
      setError("Enter a place name");
      return;
    }
    const arrivalAt = arrival ? fromLocalInput(arrival, tz) : null;
    const departureAt = departure ? fromLocalInput(departure, tz) : null;
    if (arrivalAt && departureAt && departureAt < arrivalAt) {
      setError("Departure must be after arrival");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = { name: place.name.trim(), lat: place.lat, lng: place.lng, arrivalAt, departureAt, notes };
      if (mode.kind === "add") {
        await api(`/api/trips/${tripId}/stops`, { body: { ...body, afterStopId: mode.afterStopId } });
        toast.success(`${body.name} added to the route`);
      } else {
        await api(`/api/trips/${tripId}/stops/${mode.stop.id}`, { method: "PATCH", body: { ...body, baseVersion } });
        toast.success("Stop updated");
      }
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409 && (e.data as { latest?: StopDoc })?.latest) {
        setConflict((e.data as { latest: StopDoc }).latest);
      } else setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const title = mode.kind === "add" ? "Add a stop" : `Edit ${mode.stop.name}`;
  const stayMs = arrival && departure ? fromLocalInput(departure, tz) - fromLocalInput(arrival, tz) : null;

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      footer={
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancel
          </Button>
          <Button className="flex-1" onClick={save} loading={busy}>
            {mode.kind === "add" ? "Add stop" : "Save"}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        {mode.kind === "add" && <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-800">{mode.label}</p>}
        {conflict && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
            <p className="flex items-center gap-1.5 font-bold text-amber-800">
              <TriangleAlert className="h-4 w-4" /> Someone else saved this stop while you were editing
            </p>
            <p className="mt-1 text-amber-900">
              Latest: <b>{conflict.name}</b>
              {conflict.arrivalAt ? ` · arrives ${formatDateTime(conflict.arrivalAt, tz)}` : ""}
              {conflict.departureAt ? ` · leaves ${formatDateTime(conflict.departureAt, tz)}` : ""}
              {conflict.notes ? ` · “${conflict.notes}”` : ""}
            </p>
            <p className="mt-1 text-xs text-amber-800">Your draft is kept below. Use theirs, or keep yours and save again.</p>
            <div className="mt-2 flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  load(conflict);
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
                }}
              >
                Keep my draft
              </Button>
            </div>
          </div>
        )}
        <Field label="Place" htmlFor="stop-place" hint="Pick a suggestion to pin it on the map, or just type a name.">
          <PlaceInput id="stop-place" value={place} onChange={setPlace} placeholder="e.g. Ajmer" autoFocus={mode.kind === "add"} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Arrival" htmlFor="arr">
            <Input id="arr" type="datetime-local" value={arrival} onChange={(e) => setArrival(e.target.value)} />
          </Field>
          <Field label="Departure" htmlFor="dep">
            <Input id="dep" type="datetime-local" value={departure} min={arrival || undefined} onChange={(e) => setDeparture(e.target.value)} />
          </Field>
        </div>
        {stayMs != null && stayMs >= 0 && <p className="-mt-2 text-xs font-semibold text-muted">Stay: {formatStay(stayMs)}</p>}
        <Field label="Notes" htmlFor="notes">
          <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Hotel, things to see, meeting point…" maxLength={500} />
        </Field>
        {error && <p className="text-sm font-semibold text-red-600">{error}</p>}
        {mode.kind === "edit" && stops.length > 0 && <p className="text-xs text-muted">Times are in {tz}.</p>}
      </div>
    </Sheet>
  );
}

export function formatStay(ms: number): string {
  const mins = Math.round(ms / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h${m ? ` ${m}m` : ""}`;
  return `${m}m`;
}
