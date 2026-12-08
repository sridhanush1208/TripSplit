"use client";

import { ArrowRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthProvider";
import { PlaceInput, type Place } from "@/components/PlaceInput";
import { RequireAuth } from "@/components/RequireAuth";
import { Button, Card, Field, Input, Select } from "@/components/ui";
import { dayKey } from "@/domain/time";
import { api, errorMessage } from "@/lib/client/api";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD", "THB", "JPY", "AUD", "CAD"];

function NewTripForm() {
  const router = useRouter();
  const { displayName } = useAuth();
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
  const [today] = useState(() => dayKey(Date.now(), tz));
  const [name, setName] = useState("");
  const [origin, setOrigin] = useState<Place>({ name: "", lat: null, lng: null });
  const [destination, setDestination] = useState<Place>({ name: "", lat: null, lng: null });
  const [startDate, setStart] = useState(today);
  const [endDate, setEnd] = useState(today);
  const [currency, setCurrency] = useState("INR");
  const [me, setMe] = useState(displayName);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Give your trip a name";
    if (!origin.name.trim()) errs.origin = "Where does the trip start?";
    if (!destination.name.trim()) errs.destination = "Where does it end?";
    if (endDate < startDate) errs.endDate = "End date must be after the start";
    if (!me.trim()) errs.me = "Enter your name";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const { tripId } = await api<{ tripId: string }>("/api/trips", {
        body: { name, origin, destination, startDate, endDate, baseCurrency: currency, timezone: tz, displayName: me },
      });
      toast.success("Trip created! Invite your friends from the People tab.");
      router.push(`/trips/${tripId}`);
    } catch (err) {
      toast.error(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <main id="main" tabIndex={-1} className="outline-none mx-auto w-full max-w-xl flex-1 px-4 py-6 sm:py-10">
      <h1 className="text-2xl font-extrabold tracking-tight">Plan a new trip</h1>
      <p className="mt-1 text-sm text-muted">You&apos;ll be the Trip Admin. You can add stops in between later.</p>
      <Card className="mt-5 p-5">
        <form onSubmit={submit} className="space-y-4">
          <Field label="Trip name" htmlFor="name" error={errors.name}>
            <Input id="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Rajasthan Trip" maxLength={60} autoFocus />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Origin" htmlFor="origin" error={errors.origin}>
              <PlaceInput id="origin" value={origin} onChange={setOrigin} placeholder="Delhi" />
            </Field>
            <Field label="Destination" htmlFor="dest" error={errors.destination}>
              <PlaceInput id="dest" value={destination} onChange={setDestination} placeholder="Udaipur" />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Start date" htmlFor="start">
              <Input id="start" type="date" value={startDate} onChange={(e) => setStart(e.target.value)} />
            </Field>
            <Field label="End date" htmlFor="end" error={errors.endDate}>
              <Input id="end" type="date" value={endDate} min={startDate} onChange={(e) => setEnd(e.target.value)} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label="Base currency" htmlFor="cur">
              <Select id="cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            </Field>
            <Field label="Your name in this trip" htmlFor="me" error={errors.me}>
              <Input id="me" value={me} onChange={(e) => setMe(e.target.value)} maxLength={40} />
            </Field>
          </div>
          <p className="text-xs text-muted">Times are shown in {tz}.</p>
          <Button type="submit" size="lg" className="w-full" loading={busy}>
            Create trip <ArrowRight className="h-4 w-4" />
          </Button>
        </form>
      </Card>
    </main>
  );
}

export default function NewTripPage() {
  return (
    <RequireAuth title="Sign in to plan a trip">
      <NewTripForm />
    </RequireAuth>
  );
}
