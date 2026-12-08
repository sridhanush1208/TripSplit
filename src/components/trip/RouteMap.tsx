"use client";

import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { useEffect, useMemo } from "react";
import { MapContainer, Marker, Polyline, TileLayer, Tooltip, useMap } from "react-leaflet";
import { MODE_META } from "@/components/icons";
import { legId } from "@/domain/route";
import type { LegDoc, StopDoc } from "@/lib/types";

/** Re-fits the map only when the stop coordinates change (not on every live update of other fields). */
function FitBounds({ points }: { points: [number, number][] }) {
  const map = useMap();
  const pointsKey = points.map((p) => p.join(",")).join("|");
  useEffect(() => {
    const pts = pointsKey ? pointsKey.split("|").map((p) => p.split(",").map(Number) as [number, number]) : [];
    if (pts.length === 0) return;
    if (pts.length === 1) map.setView(pts[0], 9);
    else map.fitBounds(L.latLngBounds(pts), { padding: [36, 36] });
  }, [pointsKey, map]);
  return null;
}

const pin = (n: number, color: string) =>
  L.divIcon({
    className: "",
    html: `<div class="stop-pin" style="background:${color}">${n}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });

export default function RouteMap({ stops, legs }: { stops: StopDoc[]; legs: Map<string, LegDoc> }) {
  const located = stops.map((s, i) => ({ s, i })).filter(({ s }) => s.lat != null && s.lng != null);
  const points = located.map(({ s }) => [s.lat!, s.lng!] as [number, number]);
  const segments = useMemo(() => {
    const out: { id: string; from: [number, number]; to: [number, number]; color: string; dashed: boolean; label: string }[] = [];
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) continue;
      const leg = legs.get(legId(a.id, b.id));
      const meta = MODE_META[leg?.mode ?? "other"];
      out.push({ id: `${a.id}-${b.id}`, from: [a.lat, a.lng], to: [b.lat, b.lng], color: meta.color, dashed: leg?.mode === "flight" || leg?.mode === "walk", label: `${a.name} → ${b.name}: ${meta.label}` });
    }
    return out;
  }, [stops, legs]);

  return (
    <MapContainer center={[22.5, 79]} zoom={4} scrollWheelZoom={false} className="h-full w-full" attributionControl>
      <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
      {segments.map((seg) => (
        <Polyline key={seg.id} positions={[seg.from, seg.to]} pathOptions={{ color: seg.color, weight: 5, opacity: 0.9, dashArray: seg.dashed ? "8 10" : undefined }}>
          <Tooltip sticky>{seg.label}</Tooltip>
        </Polyline>
      ))}
      {located.map(({ s, i }) => (
        <Marker key={s.id} position={[s.lat!, s.lng!]} icon={pin(i + 1, i === 0 ? "#15803d" : i === stops.length - 1 ? "#E06D0C" : "#2F2A8E")}>
          <Tooltip direction="top" offset={[0, -12]}>
            {s.name}
          </Tooltip>
        </Marker>
      ))}
      <FitBounds points={points} />
    </MapContainer>
  );
}
