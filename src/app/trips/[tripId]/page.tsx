"use client";

import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { MapPin, Plus } from "lucide-react";
import dynamic from "next/dynamic";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MODE_META } from "@/components/icons";
import { IdeasSheet } from "@/components/trip/IdeasSheet";
import { LegRow } from "@/components/trip/LegRow";
import { StopCard } from "@/components/trip/StopCard";
import { StopSheet, type StopSheetMode } from "@/components/trip/StopSheet";
import { useTrip } from "@/components/trip/TripProvider";
import { Button, Card, Skeleton } from "@/components/ui";
import { legId, routeDistanceKm } from "@/domain/route";
import { TRAVEL_MODES } from "@/domain/types";
import { api, errorMessage } from "@/lib/client/api";
import type { StopDoc } from "@/lib/types";

const RouteMap = dynamic(() => import("@/components/trip/RouteMap"), { ssr: false, loading: () => <Skeleton className="h-full w-full rounded-none" /> });

/** Route planner: ordered stops with the legs between them (drag to reorder, insert anywhere) beside a live map. */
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

  const totalKm = useMemo(() => routeDistanceKm(ordered, (from, to) => legs.get(legId(from, to))?.mode), [ordered, legs]);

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
