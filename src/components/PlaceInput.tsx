"use client";

import { MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui";

export interface Place {
  name: string;
  lat: number | null;
  lng: number | null;
}

interface Suggestion {
  name: string;
  detail: string;
  lat: number;
  lng: number;
}

/**
 * Free-text place input with live suggestions from Photon (OpenStreetMap, no API key).
 * If the geocoder is slow or down, the typed name is still used (map pin is just skipped).
 */
export function PlaceInput({ value, onChange, placeholder, id, autoFocus }: { value: Place; onChange: (p: Place) => void; placeholder?: string; id?: string; autoFocus?: boolean }) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const ctrl = useRef<AbortController | null>(null);
  const skipNext = useRef(false);

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false;
      return;
    }
    const q = value.name.trim();
    clearTimeout(timer.current);
    if (q.length < 2 || value.lat != null) return;
    timer.current = setTimeout(async () => {
      ctrl.current?.abort();
      const c = new AbortController();
      ctrl.current = c;
      const t = setTimeout(() => c.abort(), 4000);
      try {
        const res = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=en`, { signal: c.signal });
        const json = await res.json();
        type Feature = { properties: Record<string, string>; geometry: { coordinates: [number, number] } };
        const seen = new Set<string>();
        const list: Suggestion[] = (json.features as Feature[])
          .map((f) => ({
            name: f.properties.name ?? q,
            detail: [f.properties.state, f.properties.country].filter(Boolean).join(", "),
            lat: f.geometry.coordinates[1],
            lng: f.geometry.coordinates[0],
          }))
          .filter((s) => {
            const k = `${s.name}|${s.detail}`;
            if (seen.has(k)) return false;
            seen.add(k);
            return true;
          });
        setItems(list);
        setOpen(true);
        setActive(-1);
      } catch {
        setItems([]);
      } finally {
        clearTimeout(t);
      }
    }, 300);
    return () => clearTimeout(timer.current);
  }, [value.name, value.lat]);

  const pick = (s: Suggestion) => {
    skipNext.current = true;
    onChange({ name: s.name, lat: s.lat, lng: s.lng });
    setOpen(false);
    setItems([]);
  };

  return (
    <div className="relative">
      <MapPin className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${value.lat != null ? "text-brand-600" : "text-muted"}`} />
      <Input
        id={id}
        autoFocus={autoFocus}
        className="pl-9"
        value={value.name}
        placeholder={placeholder}
        autoComplete="off"
        maxLength={80}
        onChange={(e) => onChange({ name: e.target.value, lat: null, lng: null })}
        onFocus={() => items.length && setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, items.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          }
        }}
      />
      {open && items.length > 0 && value.lat == null && value.name.trim().length >= 2 && (
        <ul className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-line bg-white py-1 shadow-[var(--shadow-pop)]">
          {items.map((s, i) => (
            <li key={`${s.name}-${s.lat}-${i}`}>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
                className={`flex w-full items-start gap-2 px-3 py-2 text-left text-sm hover:bg-canvas ${i === active ? "bg-canvas" : ""}`}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" />
                <span>
                  <span className="font-semibold">{s.name}</span>
                  {s.detail && <span className="block text-xs text-muted">{s.detail}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
