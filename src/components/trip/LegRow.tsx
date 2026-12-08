"use client";

import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { MODE_META } from "@/components/icons";
import { estimateLeg, haversineKm } from "@/domain/route";
import { TRAVEL_MODES, type TravelMode } from "@/domain/types";
import { api, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import type { LegDoc, StopDoc } from "@/lib/types";
import { useTrip } from "./TripProvider";

/** "45 min", "2h", "4h 54m". */
function fmtMinutes(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h${m ? ` ${m}m` : ""}`;
}

/**
 * The journey between two stops: its travel mode (tap to change, versioned save), an estimated distance
 * and time, and an "Add stop here" button that inserts a stop between the two.
 */
export function LegRow({ from, to, leg, editable, onAdd }: { from: StopDoc; to: StopDoc; leg: LegDoc | undefined; editable: boolean; onAdd: () => void }) {
  const { tripId } = useTrip();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState<TravelMode | null>(null);
  const mode = leg?.mode ?? "car";
  const meta = MODE_META[mode];
  const est = from.lat != null && to.lat != null && from.lng != null && to.lng != null ? estimateLeg(mode, haversineKm({ lat: from.lat, lng: from.lng }, { lat: to.lat, lng: to.lng })) : null;

  async function setMode(m: TravelMode) {
    if (!leg || m === leg.mode) return setOpen(false);
    setSaving(m);
    try {
      await api(`/api/trips/${tripId}/legs/${leg.id}`, { method: "PATCH", body: { mode: m, baseVersion: leg.version } });
      toast.success(`${from.name} → ${to.name} is now by ${MODE_META[m].label.toLowerCase()}`);
      setOpen(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="relative ml-[19px] border-l-2 border-dashed py-2 pl-6" style={{ borderColor: meta.color }}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!editable || !leg}
          onClick={() => setOpen((o) => !o)}
          className={cn("inline-flex items-center gap-1.5 rounded-full border bg-white px-3 py-1.5 text-sm font-semibold shadow-sm transition", editable && "hover:border-brand-300")}
          style={{ borderColor: `${meta.color}55`, color: meta.color }}
          aria-label={`Travel mode from ${from.name} to ${to.name}: ${meta.label}. ${editable ? "Change" : ""}`}
        >
          <meta.icon className="h-4 w-4" /> {leg ? meta.label : "Updating…"}
        </button>
        {est && (
          <span className="text-xs font-semibold text-muted">
            ~{est.km} km · ~{fmtMinutes(est.minutes)}
          </span>
        )}
        {editable && (
          <button type="button" onClick={onAdd} className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-brand-600 hover:bg-brand-50">
            <Plus className="h-3.5 w-3.5" /> Add stop here
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 grid grid-cols-4 gap-1.5 rounded-2xl border border-line bg-white p-2 shadow-[var(--shadow-card)] sm:grid-cols-8">
          {TRAVEL_MODES.map((m) => {
            const mm = MODE_META[m];
            return (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                disabled={!!saving}
                className={cn("flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-[11px] font-semibold transition hover:bg-canvas", m === mode && "bg-brand-50 ring-2 ring-brand-200")}
              >
                <mm.icon className={cn("h-5 w-5", saving === m && "animate-pulse")} style={{ color: mm.color }} />
                {mm.label.split(" ")[0]}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
