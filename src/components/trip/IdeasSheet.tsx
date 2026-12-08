"use client";

import { Clock, ExternalLink, Lightbulb, MapPin, RefreshCw, Sparkles, UtensilsCrossed } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge, Button, Sheet, Skeleton } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { guideUrl, type IdeasResponse } from "@/lib/ideas";
import type { StopDoc } from "@/lib/types";
import { useTrip } from "./TripProvider";

// Session cache so reopening a stop is instant (the server caches too).
const memo = new Map<string, IdeasResponse>();
const inflight = new Map<string, Promise<IdeasResponse>>();
const memoKey = (tripId: string, s: StopDoc) => `${tripId}/${s.id}/${s.name}/${s.arrivalAt ?? ""}/${s.departureAt ?? ""}`;

export function IdeasSheet({ stop, onClose }: { stop: StopDoc | null; onClose: () => void }) {
  if (!stop) return null;
  return <IdeasBody key={stop.id} stop={stop} onClose={onClose} />;
}

function IdeasBody({ stop, onClose }: { stop: StopDoc; onClose: () => void }) {
  const { tripId } = useTrip();
  const key = memoKey(tripId, stop);
  const [data, setData] = useState<IdeasResponse | null>(() => memo.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [request, setRequest] = useState<{ n: number; refresh: boolean }>({ n: memo.has(key) ? 0 : 1, refresh: false });

  useEffect(() => {
    if (request.n === 0) return;
    let live = true;
    // One network request per (stop, attempt), even if the effect runs twice (React Strict Mode).
    const flightKey = `${key}#${request.n}`;
    let p = inflight.get(flightKey);
    if (!p) {
      p = api<IdeasResponse>(`/api/trips/${tripId}/stops/${stop.id}/ideas`, { body: { refresh: request.refresh } }).then((r) => {
        memo.set(key, r);
        return r;
      });
      inflight.set(flightKey, p);
      p.catch(() => {}).finally(() => inflight.delete(flightKey));
    }
    p.then((r) => live && setData(r)).catch((e) => live && setError(errorMessage(e)));
    return () => {
      live = false;
    };
  }, [request, tripId, stop.id, key]);

  const loading = request.n > 0 && !data && !error;
  const reload = (refresh: boolean) => {
    setError(null);
    if (refresh) setData(null);
    setRequest((r) => ({ n: r.n + 1, refresh }));
  };

  return (
    <Sheet
      open
      onClose={onClose}
      wide
      title={
        <span className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-accent-500" /> Ideas for {stop.name}
        </span>
      }
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <a href={guideUrl(stop.name)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-600 hover:underline">
            <ExternalLink className="h-4 w-4" /> Open travel guide
          </a>
          {data && (
            <Button size="sm" variant="ghost" onClick={() => reload(true)}>
              <RefreshCw className="h-4 w-4" /> New ideas
            </Button>
          )}
        </div>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="accent">
          <Sparkles className="h-3 w-3" /> AI suggestions
        </Badge>
        <span className="text-xs text-muted">From Google Gemini. Check opening times before you go. AI never touches your money: splits and settlement are plain code.</span>
      </div>

      {loading && (
        <div className="space-y-3" aria-busy="true" aria-label="Loading suggestions">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-5 w-40" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-16 w-full" />
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm">
          <p className="font-semibold text-amber-900">{error}</p>
          <p className="mt-1 text-amber-900/80">You can still open the travel guide below. Your route and expenses are not affected.</p>
          <Button size="sm" variant="outline" className="mt-3" onClick={() => reload(false)}>
            Try again
          </Button>
        </div>
      )}

      {data && (
        <div className="space-y-5">
          <p className="rounded-2xl bg-canvas p-3.5 text-sm leading-relaxed">{data.ideas.overview}</p>

          <section>
            <h4 className="mb-2 flex items-center gap-2 text-sm font-bold">
              <MapPin className="h-4 w-4 text-brand-600" /> Places to visit
            </h4>
            <ul className="space-y-2">
              {data.ideas.places.map((p) => (
                <li key={p.name} className="rounded-2xl border border-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">{p.name}</span>
                    {p.time && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-muted">
                        <Clock className="h-3.5 w-3.5" /> {p.time}
                      </span>
                    )}
                  </div>
                  <p className="mt-0.5 text-sm text-ink/80">{p.why}</p>
                </li>
              ))}
            </ul>
          </section>

          <section>
            <h4 className="mb-2 flex items-center gap-2 text-sm font-bold">
              <UtensilsCrossed className="h-4 w-4 text-accent-600" /> Local food to try
            </h4>
            <ul className="grid gap-2 sm:grid-cols-2">
              {data.ideas.food.map((f) => (
                <li key={f.name} className="rounded-2xl border border-line p-3">
                  <span className="font-bold">{f.name}</span>
                  <p className="mt-0.5 text-sm text-ink/80">{f.why}</p>
                </li>
              ))}
            </ul>
          </section>

          {data.ideas.tips.length > 0 && (
            <section>
              <h4 className="mb-2 flex items-center gap-2 text-sm font-bold">
                <Lightbulb className="h-4 w-4 text-amber-500" /> Tips
              </h4>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink/80">
                {data.ideas.tips.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </ul>
            </section>
          )}
          {data.cached && <p className="text-[11px] text-muted">Saved suggestion: no AI call was needed.</p>}
        </div>
      )}
    </Sheet>
  );
}
