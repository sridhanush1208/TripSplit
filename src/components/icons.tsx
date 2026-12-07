import { BedDouble, Bike, Bus, Car, CircleEllipsis, Footprints, Plane, Route, Ship, ShoppingBag, Ticket, TrainFront, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { Category, TravelMode } from "@/domain/types";

export const MODE_META: Record<TravelMode, { label: string; icon: LucideIcon; color: string }> = {
  car: { label: "Car / cab", icon: Car, color: "#4F4FCF" },
  bus: { label: "Bus", icon: Bus, color: "#F7892B" },
  train: { label: "Train", icon: TrainFront, color: "#0EA5E9" },
  flight: { label: "Flight", icon: Plane, color: "#A855F7" },
  bike: { label: "Bike / two-wheeler", icon: Bike, color: "#10B981" },
  walk: { label: "Walking", icon: Footprints, color: "#64748B" },
  ferry: { label: "Ferry", icon: Ship, color: "#14B8A6" },
  other: { label: "Other", icon: Route, color: "#94A3B8" },
};

export const CATEGORY_META: Record<Category, { label: string; icon: LucideIcon; color: string }> = {
  stay: { label: "Stay", icon: BedDouble, color: "#4F4FCF" },
  food: { label: "Food", icon: UtensilsCrossed, color: "#F7892B" },
  transport: { label: "Transport", icon: Car, color: "#0EA5E9" },
  activities: { label: "Activities", icon: Ticket, color: "#10B981" },
  shopping: { label: "Shopping", icon: ShoppingBag, color: "#E11D48" },
  other: { label: "Other", icon: CircleEllipsis, color: "#94A3B8" },
};

export function Logo({ className = "", light = false }: { className?: string; light?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 font-extrabold tracking-tight ${className}`}>
      <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-accent-400 to-accent-600 text-white shadow-sm">
        <svg viewBox="0 0 24 24" className="h-4.5 w-4.5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
          <circle cx="6" cy="18" r="2.2" />
          <circle cx="18" cy="6" r="2.2" />
          <path d="M8 18h6a4 4 0 0 0 0-8h-4a4 4 0 0 1 0-8h6" transform="translate(0 2)" />
        </svg>
      </span>
      <span className={light ? "text-white" : "text-brand-900"}>
        Trip<span className="text-accent-500">Split</span>
      </span>
    </span>
  );
}
