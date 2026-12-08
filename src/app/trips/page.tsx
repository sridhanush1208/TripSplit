"use client";

import { collection, onSnapshot, query, where } from "firebase/firestore";
import { ArrowRight, CalendarDays, Plus, Sparkles, TicketsPlane } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthProvider";
import { RequireAuth } from "@/components/RequireAuth";
import { Badge, Button, Card, EmptyState, ErrorState, Input, Skeleton } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";
import { clientDb } from "@/lib/firebase/client";
import type { TripDoc } from "@/lib/types";

function fmtRange(a: string, b: string) {
  const f = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
  return `${f(a)} – ${f(b)}`;
}

function TripList() {
  const { user } = useAuth();
  const router = useRouter();
  const [trips, setTrips] = useState<TripDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [demoBusy, setDemoBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    const q = query(collection(clientDb(), "trips"), where("memberUids", "array-contains", user.uid));
    return onSnapshot(
      q,
      (snap) => {
        setTrips(snap.docs.map((d) => ({ ...(d.data() as TripDoc), id: d.id })).sort((a, b) => b.createdAt - a.createdAt));
        setError(null);
      },
      () => setError("Couldn't load your trips. Check your connection."),
    );
  }, [user]);

  async function demo() {
    setDemoBusy(true);
    try {
      const { tripId } = await api<{ tripId: string }>("/api/demo", { method: "POST", body: {} });
      router.push(`/trips/${tripId}`);
    } catch (e) {
      toast.error(errorMessage(e));
      setDemoBusy(false);
    }
  }

  return (
    <main id="main" tabIndex={-1} className="outline-none mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm font-semibold text-muted">Welcome back</p>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Your trips</h1>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={demo} loading={demoBusy}>
            <Sparkles className="h-4 w-4" /> Demo trip
          </Button>
          <Button onClick={() => router.push("/trips/new")}>
            <Plus className="h-4 w-4" /> New trip
          </Button>
        </div>
      </div>

      <form
        className="mt-5 flex max-w-md gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const c = code.trim().toUpperCase();
          if (c) router.push(`/join/${c}`);
        }}
      >
        <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Have a join code? e.g. K7Q2MX" maxLength={8} className="uppercase tracking-widest" aria-label="Join code" />
        <Button type="submit" variant="outline" disabled={!code.trim()}>
          Join
        </Button>
      </form>

      <div className="mt-6">
        {error ? (
          <ErrorState message={error} />
        ) : trips === null ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-36" />
            ))}
          </div>
        ) : trips.length === 0 ? (
          <Card>
            <EmptyState
              icon={<TicketsPlane className="h-7 w-7" />}
              title="No trips yet"
              body="Create a trip and invite your friends, or open the ready-made Rajasthan demo to see everything in action."
              action={
                <div className="flex gap-2">
                  <Button variant="secondary" onClick={demo} loading={demoBusy}>
                    Open demo
                  </Button>
                  <Button onClick={() => router.push("/trips/new")}>Create a trip</Button>
                </div>
              }
            />
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {trips.map((t) => (
              <Link key={t.id} href={`/trips/${t.id}`} className="group">
                <Card className="h-full p-5 transition group-hover:border-brand-300">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate text-lg font-extrabold">{t.name}</h2>
                      <p className="mt-0.5 truncate text-sm font-semibold text-muted">
                        {t.origin} → {t.destination}
                      </p>
                    </div>
                    <Badge tone={t.status === "closed" ? "neutral" : "pos"}>{t.status === "closed" ? "Closed" : "Active"}</Badge>
                  </div>
                  <div className="mt-4 flex items-center justify-between text-sm text-muted">
                    <span className="flex items-center gap-1.5">
                      <CalendarDays className="h-4 w-4" /> {fmtRange(t.startDate, t.endDate)}
                    </span>
                    <span className="flex items-center gap-1 font-semibold text-brand-600">
                      Open <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                    </span>
                  </div>
                  <div className="mt-3 flex gap-2">
                    {t.adminUids.includes(user!.uid) && <Badge tone="brand">Admin</Badge>}
                    {t.isDemo && <Badge tone="accent">Demo</Badge>}
                    <Badge>{t.memberUids.length} with access</Badge>
                  </div>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}

export default function TripsPage() {
  return (
    <RequireAuth title="Sign in to see your trips">
      <TripList />
    </RequireAuth>
  );
}
