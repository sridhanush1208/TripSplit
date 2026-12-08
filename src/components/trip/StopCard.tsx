"use client";

import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, GripVertical, Pencil, Sparkles, Trash2 } from "lucide-react";
import { Badge, Button, Card } from "@/components/ui";
import { formatDateTime } from "@/domain/time";
import { cn } from "@/lib/cn";
import type { StopDoc } from "@/lib/types";
import { formatStay } from "./StopSheet";
import { useTrip } from "./TripProvider";

/**
 * One stop on the route timeline: position badge, times and stay length, notes, the ideas button and
 * (when the trip is open) edit, remove and a drag handle that also works with the keyboard.
 */
export function StopCard({ stop, index, total, editable, onEdit, onDelete, onIdeas }: { stop: StopDoc; index: number; total: number; editable: boolean; onEdit: () => void; onDelete: () => void; onIdeas: () => void }) {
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
