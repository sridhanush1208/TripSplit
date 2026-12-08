"use client";

import { ChartPie, Lock, Map, Receipt, Scale, Share2, Users } from "lucide-react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { RequireAuth } from "@/components/RequireAuth";
import { Avatar, Badge, Button, ErrorState, Skeleton } from "@/components/ui";
import { cn } from "@/lib/cn";
import { InviteSheet } from "./InviteSheet";
import { TripProvider, useTrip } from "./TripProvider";

const TABS = [
  { href: "", label: "Route", icon: Map },
  { href: "/expenses", label: "Expenses", icon: Receipt },
  { href: "/balances", label: "Balances", icon: Scale },
  { href: "/people", label: "People", icon: Users },
  { href: "/summary", label: "Summary", icon: ChartPie },
];

function fmtRange(a: string, b: string) {
  const f = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  const days = Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1;
  return `${f(a)} – ${f(b)} · ${days} day${days === 1 ? "" : "s"}`;
}

function Header() {
  const { trip, members, isClosed, tripId } = useTrip();
  const pathname = usePathname();
  const [invite, setInvite] = useState(false);
  const base = `/trips/${tripId}`;
  const active = (href: string) => (href === "" ? pathname === base : pathname.startsWith(base + href));
  return (
    <>
      <div className="no-print border-b border-line bg-white">
        <div className="mx-auto max-w-6xl px-4 pt-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-xl font-extrabold tracking-tight sm:text-2xl">{trip.name}</h1>
                {isClosed ? (
                  <Badge>
                    <Lock className="h-3 w-3" /> Closed
                  </Badge>
                ) : (
                  <Badge tone="pos">Live</Badge>
                )}
                {trip.isDemo && <Badge tone="accent">Demo</Badge>}
              </div>
              <p className="mt-0.5 truncate text-sm font-semibold text-muted">
                {trip.origin} → {trip.destination} · {fmtRange(trip.startDate, trip.endDate)}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden -space-x-2 sm:flex">
                {members.slice(0, 5).map((m) => (
                  <Avatar key={m.id} name={m.displayName} color={m.color} size={30} />
                ))}
              </div>
              <Button size="sm" variant="secondary" onClick={() => setInvite(true)}>
                <Share2 className="h-4 w-4" /> Invite
              </Button>
            </div>
          </div>
          <nav className="no-scrollbar -mb-px mt-3 hidden gap-1 overflow-x-auto md:flex">
            {TABS.map((t) => (
              <Link
                key={t.label}
                href={base + t.href}
                className={cn(
                  "flex items-center gap-2 border-b-2 px-3 py-2.5 text-sm font-semibold transition",
                  active(t.href) ? "border-accent-500 text-brand-800" : "border-transparent text-muted hover:text-ink",
                )}
              >
                <t.icon className="h-4 w-4" /> {t.label}
              </Link>
            ))}
          </nav>
          <div className="h-3 md:hidden" />
        </div>
      </div>
      <nav className="no-print fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
        <div className="grid grid-cols-5">
          {TABS.map((t) => (
            <Link key={t.label} href={base + t.href} className={cn("flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold", active(t.href) ? "text-brand-700" : "text-muted")}>
              <t.icon className={cn("h-5 w-5", active(t.href) && "text-accent-500")} />
              {t.label}
            </Link>
          ))}
        </div>
      </nav>
      <InviteSheet open={invite} onClose={() => setInvite(false)} />
    </>
  );
}

function Loading() {
  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="mt-2 h-4 w-80" />
      <div className="mt-6 grid gap-4 md:grid-cols-2">
        <Skeleton className="h-80" />
        <Skeleton className="h-80" />
      </div>
    </div>
  );
}

function Inner({ children }: { children: ReactNode }) {
  const { tripId } = useParams<{ tripId: string }>();
  const { user } = useAuth();
  const router = useRouter();
  return (
    <TripProvider
      tripId={tripId}
      uid={user!.uid}
      fallback={(s) => (s.status === "loading" ? <Loading /> : <ErrorState message={s.status === "error" ? s.message : ""} onRetry={() => router.push("/trips")} />)}
    >
      <Header />
      <main id="main" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 outline-none md:pb-12">
        {children}
      </main>
    </TripProvider>
  );
}

export function TripShell({ children }: { children: ReactNode }) {
  return (
    <RequireAuth title="Sign in to open this trip">
      <Inner>{children}</Inner>
    </RequireAuth>
  );
}
