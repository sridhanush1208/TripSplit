"use client";

import { ArrowRight, Calculator, FlaskConical, Handshake, Map, Plus, Receipt, Users } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { useAuth } from "@/components/auth/AuthProvider";
import { Logo } from "@/components/icons";
import { Button } from "@/components/ui";
import { api, errorMessage } from "@/lib/client/api";

const PILLARS = [
  { icon: Map, title: "Plan", body: "Multi-stop routes with a travel mode for every leg. Insert a stop mid-route and everyone sees it instantly." },
  { icon: Users, title: "Collaborate", body: "Invite with a link, code or QR. Late joiners and early leavers are tracked by their exact join and leave times." },
  { icon: Receipt, title: "Track", body: "Add an expense in a few taps. Equal, exact, shares or percent splits that always add up to the paisa." },
  { icon: Handshake, title: "Settle", body: "Live balances and a settle-up plan at the end: provably the fewest payments for up to 16 people with balances, a fast simplified plan beyond that. Charts for everything." },
];

export default function Landing() {
  const { user, signInGuest, configured } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function startDemo() {
    setBusy(true);
    try {
      if (!user) await signInGuest("Guest");
      const { tripId } = await api<{ tripId: string }>("/api/demo", { method: "POST", body: {} });
      router.push(`/trips/${tripId}`);
    } catch (e) {
      toast.error(errorMessage(e));
      setBusy(false);
    }
  }

  return (
    <main id="main" tabIndex={-1} className="outline-none flex-1">
      <section className="hero-bg relative overflow-hidden text-white">
        <div className="mx-auto max-w-6xl px-5 pb-20 pt-6">
          <div className="flex items-center justify-between">
            <Logo light />
            <div className="flex items-center gap-2">
              <Link href="/lab" className="hidden rounded-lg px-3 py-1.5 text-sm font-semibold text-white/80 hover:bg-white/10 sm:inline-flex">
                Edge-Case Lab
              </Link>
              <Link href="/trips" className="rounded-lg bg-white/10 px-3 py-1.5 text-sm font-semibold hover:bg-white/20">
                {user ? "My trips" : "Sign in"}
              </Link>
            </div>
          </div>

          <div className="mt-16 grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-accent-100 ring-1 ring-white/15">
                Group trips, minus the spreadsheet
              </span>
              <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl">
                Plan the route.
                <br />
                Split the bill.
                <br />
                <span className="text-accent-400">Settle in seconds.</span>
              </h1>
              <p className="mt-5 max-w-xl text-lg text-white/75">
                TripSplit keeps your stops, travel modes and shared costs in one live space, charges late joiners fairly, and ends every trip with a short, fair settle-up plan.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Button variant="accent" size="lg" onClick={startDemo} loading={busy} disabled={!configured}>
                  Try the Rajasthan demo <ArrowRight className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="lg" className="border-white/20 bg-white/10 text-white hover:bg-white/20" onClick={() => router.push(user ? "/trips/new" : "/trips")}>
                  <Plus className="h-4 w-4" /> Plan a new trip
                </Button>
              </div>
              <p className="mt-3 text-xs text-white/55">The demo creates your own private copy of the sample trip: no sign-up needed.</p>
            </div>

            <div className="relative">
              <div className="rounded-3xl bg-white p-5 text-ink shadow-[var(--shadow-pop)]">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted">Rajasthan Trip · 6 days</p>
                    <p className="text-lg font-extrabold">Final settlement</p>
                  </div>
                  <span className="rounded-full bg-pos-bg px-2.5 py-1 text-xs font-bold text-pos">Minimum payments</span>
                </div>
                <div className="mt-4 flex flex-wrap items-center gap-1.5 text-sm font-semibold text-muted">
                  {["Delhi", "Jaipur", "Ajmer", "Pushkar", "Udaipur"].map((s, i, a) => (
                    <span key={s} className="flex items-center gap-1.5">
                      <span className="rounded-lg bg-canvas px-2 py-1 text-ink">{s}</span>
                      {i < a.length - 1 && <ArrowRight className="h-3.5 w-3.5" />}
                    </span>
                  ))}
                </div>
                <ul className="mt-4 space-y-2">
                  {[
                    ["Karan", "Aman", "₹2,900"],
                    ["Riya", "Aman", "₹1,700"],
                    ["Neha", "Aman", "₹300"],
                  ].map(([a, b, amt]) => (
                    <li key={a} className="flex items-center justify-between rounded-xl border border-line px-3 py-2.5">
                      <span className="font-semibold">
                        {a} <span className="text-muted">pays</span> {b}
                      </span>
                      <span className="tabular font-bold">{amt}</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-muted">Neha joined on Day 4, so she only shares the scooter rental, not the hotel or the Day 2 dinner.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {PILLARS.map((p, i) => (
            <div key={p.title} className="rounded-3xl border border-line bg-white p-5 shadow-[var(--shadow-card)]">
              <div className="flex items-center gap-2">
                <span className="grid h-10 w-10 place-items-center rounded-2xl bg-brand-50 text-brand-600">
                  <p.icon className="h-5 w-5" />
                </span>
                <span className="text-xs font-bold text-accent-500">0{i + 1}</span>
              </div>
              <h3 className="mt-3 text-lg font-extrabold">{p.title}</h3>
              <p className="mt-1 text-sm text-muted">{p.body}</p>
            </div>
          ))}
        </div>

        <div className="mt-6 grid gap-4 lg:grid-cols-2">
          <div className="rounded-3xl border border-line bg-white p-6 shadow-[var(--shadow-card)]">
            <div className="flex items-center gap-2 text-brand-700">
              <Calculator className="h-5 w-5" />
              <h3 className="font-extrabold">Money math you can audit</h3>
            </div>
            <p className="mt-2 text-sm text-muted">
              Every amount is stored in whole paise and split with the largest-remainder method, so shares always add up exactly. The server validates every change; no AI ever touches the numbers.
            </p>
          </div>
          <Link href="/lab" className="group rounded-3xl border border-line bg-white p-6 shadow-[var(--shadow-card)] transition hover:border-brand-300">
            <div className="flex items-center gap-2 text-brand-700">
              <FlaskConical className="h-5 w-5" />
              <h3 className="font-extrabold">Edge-Case Lab</h3>
              <ArrowRight className="ml-auto h-4 w-4 transition group-hover:translate-x-1" />
            </div>
            <p className="mt-2 text-sm text-muted">Runs every tricky scenario live in your browser: late joiners, early leavers, uneven rounding, circular debts, and inserting a stop mid-route.</p>
          </Link>
        </div>
      </section>

      <footer className="border-t border-line py-6 text-center text-xs text-muted">Built for GDG IIT Patna × Hack2Skill · TripSplit</footer>
    </main>
  );
}
