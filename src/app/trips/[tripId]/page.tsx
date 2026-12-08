"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, GripVertical, MapPin, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MODE_META } from "@/components/icons";
import { IdeasSheet } from "@/components/trip/IdeasSheet";
import { formatStay, StopSheet, type StopSheetMode } from "@/components/trip/StopSheet";
import { useTrip } from "@/components/trip/TripProvider";
import { Badge, Button, Card, Skeleton } from "@/components/ui";
import { estimateLeg, haversineKm, legId } from "@/domain/route";
import { formatDateTime } from "@/domain/time";
import { TRAVEL_MODES, type TravelMode } from "@/domain/types";
import { api, errorMessage } from "@/lib/client/api";
import { cn } from "@/lib/cn";
import type { LegDoc, StopDoc } from "@/lib/types";

const RouteMap = dynamic(() => import("@/components/trip/RouteMap"), { ssr: false, loading: () => <Skeleton className="h-full w-full rounded-none" /> });

function fmtMinutes(min: number) {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}h${m ? ` ${m}m` : ""}`;
}

function LegRow({ from, to, leg, editable, onAdd }: { from: StopDoc; to: StopDoc; leg: LegDoc | undefined; editable: boolean; onAdd: () => void }) {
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

function StopCard({ stop, index, total, editable, onEdit, onDelete, onIdeas }: { stop: StopDoc; index: number; total: number; editable: boolean; onEdit: () => void; onDelete: () => void; onIdeas: () => void }) {
  const { tz } = useTrip();
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: stop.id, disabled: !editable });
  const role = index === 0 ? "Origin" : index === total - 1 ? "Destination" : `Stop ${index}`;
  const color = index === 0 ? "bg-pos" : index === total - 1 ? "bg-accent-600" : "bg-brand-700";
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("relative", isDragging && "z-10 opacity-90")}>
      <Card className={cn("flex items-start gap-3 p-3.5", isDragging && "shadow-[var(--shadow-pop)]")}>
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-sm font-extrabold text-white", color)}>{index + 1}</span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="truncate text-base font-extrabold">{stop.name}</p>
            <Badge tone={index === 0 ? "pos" : index === total - 1 ? "accent" : "brand"}>{role}</Badge>
            {stop.lat == null && <Badge tone="neutral">no map pin</Badge>}
          </div>
          {(stop.arrivalAt || stop.departureAt) && (
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs font-semibold text-muted">
              <CalendarDays className="h-3.5 w-3.5" />
              {stop.arrivalAt && <span>Arrive {formatDateTime(stop.arrivalAt, tz)}</span>}
              {stop.departureAt && <span>Leave {formatDateTime(stop.departureAt, tz)}</span>}
              {stop.arrivalAt && stop.departureAt && <span className="text-brand-600">Stay {formatStay(stop.departureAt - stop.arrivalAt)}</span>}
            </p>
          )}
          {stop.notes && <p className="mt-1 line-clamp-2 text-sm text-ink/80">{stop.notes}</p>}
          <button
            type="button"
            onClick={onIdeas}
            className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-accent-50 px-3 py-1 text-xs font-bold text-accent-600 transition hover:bg-accent-100"
            aria-label={`Ideas for ${stop.name}: places to visit and local food`}
          >
            <Sparkles className="h-3.5 w-3.5" /> Places & food ideas
          </button>
        </div>
        {editable && (
          <div className="flex shrink-0 items-center">
            <Button variant="ghost" size="icon" onClick={onEdit} aria-label={`Edit ${stop.name}`}>
              <Pencil className="h-4 w-4" />
            </Button>
            <Button variant="ghost" size="icon" onClick={onDelete} aria-label={`Remove ${stop.name}`} disabled={total <= 2}>
              <Trash2 className="h-4 w-4" />
            </Button>
            <button ref={setActivatorNodeRef} {...attributes} {...listeners} className="grid h-9 w-7 cursor-grab touch-none place-items-center rounded-lg text-muted hover:bg-canvas active:cursor-grabbing" aria-label={`Drag to reorder ${stop.name}`}>
              <GripVertical className="h-5 w-5" />
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function RoutePage() {
  const { stops, legs, tripId, isClosed } = useTrip();
  const [sheet, setSheet] = useState<StopSheetMode>(null);
  const [ideasFor, setIdeasFor] = useState<StopDoc | null>(null);
  const [pending, setPending] = useState<string[] | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const editable = !isClosed;

  const ordered = useMemo(() => {
    if (!pending) return stops;
    const byId = new Map(stops.map((s) => [s.id, s]));
    const list = pending.map((id) => byId.get(id)).filter(Boolean) as StopDoc[];
    return list.length === stops.length ? list : stops;
  }, [pending, stops]);

  async function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const ids = ordered.map((s) => s.id);
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    const next = arrayMove(ids, from, to);
    setPending(next);
    try {
      await api(`/api/trips/${tripId}/stops/${active.id}/move`, { body: { afterStopId: to === 0 ? null : next[to - 1] } });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  }

  async function remove(stop: StopDoc) {
    if (!confirm(`Remove ${stop.name} from the route? The journeys around it will be joined up.`)) return;
    try {
      await api(`/api/trips/${tripId}/stops/${stop.id}?baseVersion=${stop.version}`, { method: "DELETE" });
      toast.success(`${stop.name} removed`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  const totalKm = useMemo(() => {
    let km = 0;
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i];
      const b = ordered[i + 1];
      if (a.lat == null || b.lat == null || a.lng == null || b.lng == null) continue;
      km += estimateLeg(legs.get(legId(a.id, b.id))?.mode ?? "car", haversineKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng })).km;
    }
    return km;
  }, [ordered, legs]);

  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.05fr]">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold">Route · {ordered.length} stops</h2>
            {totalKm > 0 && <p className="text-xs font-semibold text-muted">About {totalKm.toLocaleString("en-IN")} km door to door</p>}
          </div>
          {editable && (
            <Button size="sm" variant="secondary" onClick={() => setSheet({ kind: "add", afterStopId: ordered[ordered.length - 1]?.id ?? null, label: `After ${ordered[ordered.length - 1]?.name ?? "the start"} (new destination)` })}>
              <Plus className="h-4 w-4" /> Add stop
            </Button>
          )}
        </div>
        {editable && (
          <button
            type="button"
            onClick={() => setSheet({ kind: "add", afterStopId: null, label: `Before ${ordered[0]?.name} (new origin)` })}
            className="mb-2 ml-[11px] inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold text-brand-600 hover:bg-brand-50"
          >
            <Plus className="h-3.5 w-3.5" /> Add a stop before the origin
          </button>
        )}
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={ordered.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            <div>
              {ordered.map((s, i) => (
                <div key={s.id}>
                  <StopCard stop={s} index={i} total={ordered.length} editable={editable} onEdit={() => setSheet({ kind: "edit", stop: s })} onDelete={() => remove(s)} onIdeas={() => setIdeasFor(s)} />
                  {i < ordered.length - 1 && (
                    <LegRow
                      from={s}
                      to={ordered[i + 1]}
                      leg={legs.get(legId(s.id, ordered[i + 1].id))}
                      editable={editable && !pending}
                      onAdd={() => setSheet({ kind: "add", afterStopId: s.id, label: `Between ${s.name} and ${ordered[i + 1].name}` })}
                    />
                  )}
                </div>
              ))}
            </div>
          </SortableContext>
        </DndContext>
        {editable && <p className="mt-3 text-xs text-muted">Tip: drag the handle to reorder. Tap a travel mode to change how you get between two stops. Everyone sees changes instantly.</p>}
      </section>
      <section className="lg:sticky lg:top-20 lg:self-start">
        <Card className="h-72 overflow-hidden sm:h-96 lg:h-[calc(100dvh-12rem)]">
          {ordered.some((s) => s.lat != null) ? (
            <RouteMap stops={ordered} legs={legs} />
          ) : (
            <div className="grid h-full place-items-center p-6 text-center text-sm text-muted">
              <div>
                <MapPin className="mx-auto mb-2 h-8 w-8 text-brand-300" />
                Pick places from the suggestions to see the route on the map.
              </div>
            </div>
          )}
        </Card>
        <div className="mt-2 flex flex-wrap gap-2">
          {TRAVEL_MODES.filter((m) => [...legs.values()].some((l) => l.mode === m)).map((m) => (
            <span key={m} className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted">
              <span className="h-2 w-5 rounded-full" style={{ background: MODE_META[m].color }} /> {MODE_META[m].label}
            </span>
          ))}
        </div>
      </section>
      <StopSheet mode={sheet} onClose={() => setSheet(null)} />
      <IdeasSheet stop={ideasFor} onClose={() => setIdeasFor(null)} />
    </div>
  );
}
