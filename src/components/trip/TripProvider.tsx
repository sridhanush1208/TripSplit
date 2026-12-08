"use client";

import { collection, doc, limit, onSnapshot, orderBy, query } from "firebase/firestore";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { orderMembers } from "@/domain/eligibility";
import { clientDb } from "@/lib/firebase/client";
import type { ActivityDoc, ExpenseDoc, LegDoc, MemberDoc, StopDoc, TripDoc } from "@/lib/types";

export interface TripData {
  tripId: string;
  trip: TripDoc;
  members: MemberDoc[];
  memberById: Map<string, MemberDoc>;
  stops: StopDoc[];
  legs: Map<string, LegDoc>;
  expenses: ExpenseDoc[];
  activity: ActivityDoc[];
  me: MemberDoc | null;
  isAdmin: boolean;
  isClosed: boolean;
  currency: string;
  tz: string;
}

type State = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: TripData };

const Ctx = createContext<TripData | null>(null);

function useCollection<T>(path: string[] | null, build?: (ref: ReturnType<typeof collection>) => ReturnType<typeof query>) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = path?.join("/") ?? "";
  // Callers pass an inline query builder; keep the latest in a ref so the listener re-subscribes only when the path changes.
  const buildRef = useRef(build);
  useEffect(() => {
    buildRef.current = build;
  }, [build]);
  useEffect(() => {
    if (!key) return;
    const ref = collection(clientDb(), key);
    const q = buildRef.current ? buildRef.current(ref) : ref;
    return onSnapshot(
      q,
      (snap) => {
        setItems(snap.docs.map((d) => ({ ...(d.data() as T), id: d.id })));
        setError(null);
      },
      (e) => setError(e.code === "permission-denied" ? "denied" : "Connection problem while syncing"),
    );
  }, [key]);
  return { items, error };
}

export function TripProvider({ tripId, uid, children, fallback }: { tripId: string; uid: string; children: ReactNode; fallback: (s: State) => ReactNode }) {
  const [trip, setTrip] = useState<TripDoc | null | undefined>(undefined);
  const [tripError, setTripError] = useState<string | null>(null);

  useEffect(() => {
    return onSnapshot(
      doc(clientDb(), "trips", tripId),
      (snap) => {
        setTrip(snap.exists() ? ({ ...(snap.data() as TripDoc), id: snap.id } as TripDoc) : null);
        setTripError(null);
      },
      (e) => setTripError(e.code === "permission-denied" ? "denied" : "Couldn't reach the server. Retrying…"),
    );
  }, [tripId]);

  const ready = !!trip && trip.memberUids.includes(uid);
  const base = ready ? ["trips", tripId] : null;
  const members = useCollection<MemberDoc>(base && [...base, "members"]);
  const stops = useCollection<StopDoc>(base && [...base, "stops"]);
  const legs = useCollection<LegDoc>(base && [...base, "legs"]);
  const expenses = useCollection<ExpenseDoc>(base && [...base, "expenses"], (ref) => query(ref, orderBy("occurredAt", "desc")));
  const activity = useCollection<ActivityDoc>(base && [...base, "activity"], (ref) => query(ref, orderBy("at", "desc"), limit(40)));

  const state: State = useMemo(() => {
    if (tripError === "denied" || trip === null || (trip && !trip.memberUids.includes(uid))) {
      return { status: "error", message: "This trip doesn't exist or you're not a member. Ask for an invite link." };
    }
    if (tripError) return { status: "error", message: tripError };
    const err = members.error || stops.error || legs.error || expenses.error;
    if (err) return { status: "error", message: err === "denied" ? "You no longer have access to this trip." : err };
    if (!trip || !members.items || !stops.items || !legs.items || !expenses.items) return { status: "loading" };
    const ms = orderMembers(members.items);
    const sorted = [...stops.items].sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
    const me = ms.find((m) => m.uid === uid) ?? null;
    return {
      status: "ready",
      data: {
        tripId,
        trip,
        members: ms,
        memberById: new Map(ms.map((m) => [m.id, m])),
        stops: sorted,
        legs: new Map(legs.items.map((l) => [l.id, l])),
        expenses: expenses.items,
        activity: activity.items ?? [],
        me,
        isAdmin: trip.adminUids.includes(uid),
        isClosed: trip.status === "closed",
        currency: trip.baseCurrency,
        tz: trip.timezone,
      },
    };
  }, [trip, tripError, members, stops, legs, expenses, activity, uid, tripId]);

  if (state.status !== "ready") return <>{fallback(state)}</>;
  return <Ctx.Provider value={state.data}>{children}</Ctx.Provider>;
}

export function useTrip(): TripData {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTrip must be used inside TripProvider");
  return v;
}
