"use client";

import { ArrowRight, CalendarDays, Users } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppHeader } from "@/components/AppHeader";
import { useAuth } from "@/components/auth/AuthProvider";
import { RequireAuth } from "@/components/RequireAuth";
import { Avatar, Button, Card, ErrorState, Field, Input, Skeleton } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

interface Preview {
  tripId: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  status: string;
  memberNames: string[];
  alreadyMember: boolean;
}

function JoinInner() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const { displayName } = useAuth();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(displayName);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Preview>(`/api/join/${encodeURIComponent(code)}`)
      .then((p) => {
        if (p.alreadyMember) router.replace(`/trips/${p.tripId}`);
        else setPreview(p);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [code, router]);

  if (error) return <ErrorState message={error} onRetry={() => router.push("/trips")} />;
  if (!preview)
    return (
      <div className="mx-auto w-full max-w-md px-4 py-10">
        <Skeleton className="h-72" />
      </div>
    );

  const f = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <main id="main" tabIndex={-1} className="outline-none mx-auto w-full max-w-md flex-1 px-4 py-10">
      <Card className="overflow-hidden">
        <div className="hero-bg p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/70">You&apos;re invited to</p>
          <h1 className="mt-1 text-2xl font-extrabold">{preview.name}</h1>
          <p className="mt-1 font-semibold text-white/80">
            {preview.origin} → {preview.destination}
          </p>
          <p className="mt-3 flex items-center gap-1.5 text-sm text-white/75">
            <CalendarDays className="h-4 w-4" /> {f(preview.startDate)} – {f(preview.endDate)}
          </p>
        </div>
        <div className="p-6">
          <p className="flex items-center gap-1.5 text-sm font-semibold text-muted">
            <Users className="h-4 w-4" /> {preview.memberNames.length} people on this trip
          </p>
          <div className="mt-2 flex -space-x-2">
            {preview.memberNames.slice(0, 8).map((n, i) => (
              <Avatar key={i} name={n} size={34} color={["#4F46E5", "#F97316", "#0EA5E9", "#10B981", "#E11D48", "#A855F7"][i % 6]} />
            ))}
          </div>
          {preview.status === "closed" ? (
            <p className="mt-5 rounded-xl bg-canvas p-3 text-sm font-semibold text-muted">This trip has been closed by its Admin, so it can&apos;t be joined.</p>
          ) : (
            <form
              className="mt-5"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!name.trim()) return;
                setBusy(true);
                try {
                  const { tripId } = await api<{ tripId: string }>(`/api/join/${encodeURIComponent(code)}`, { body: { displayName: name } });
                  toast.success("You're in! Your join time has been recorded.");
                  router.replace(`/trips/${tripId}`);
                } catch (err) {
                  toast.error(errorMessage(err));
                  setBusy(false);
                }
              }}
            >
              <Field label="Your name in this trip" htmlFor="jn" hint="You'll only share expenses from the moment you join, unless an Admin includes you in an earlier one.">
                <Input id="jn" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus />
              </Field>
              <Button type="submit" size="lg" className="mt-4 w-full" loading={busy} disabled={!name.trim()}>
                Join trip <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          )}
        </div>
      </Card>
    </main>
  );
}

export default function JoinPage() {
  return (
    <>
      <AppHeader />
      <RequireAuth title="Sign in to join this trip" subtitle="Use Google, or just your name as a guest.">
        <JoinInner />
      </RequireAuth>
    </>
  );
}
