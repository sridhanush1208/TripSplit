import { generateNKeysBetween } from "fractional-indexing";
import { customAlphabet } from "nanoid";
import { computeShares } from "@/domain/split";
import { legId } from "@/domain/route";
import { dayKey, fromLocalInput } from "@/domain/time";
import type { Category, TravelMode } from "@/domain/types";
import { adminDb } from "@/lib/firebase/admin";
import { MEMBER_COLORS, type ExpenseDoc, type LegDoc, type MemberDoc, type StopDoc, type TripDoc } from "@/lib/types";
import type { AuthedUser } from "./http";
import { newId } from "./trips";

const joinCodeGen = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);
const TZ = "Asia/Kolkata";

/**
 * Creates a private copy of the brief's sample scenario for the caller:
 * Aman (you, Admin), Riya and Karan; route Delhi → Jaipur → Ajmer → Pushkar → Udaipur;
 * Neha joins on Day 4 at 14:00. Day 6 is today, so you can add expenses and close the trip.
 */
export async function createDemoTrip(user: AuthedUser) {
  const db = adminDb();
  const today = dayKey(Date.now(), TZ);
  const startMs = fromLocalInput(`${today}T12:00`, TZ) - 5 * 86400000;
  const startDate = dayKey(startMs, TZ);
  const day = (n: number, hhmm: string) => fromLocalInput(`${dayKey(startMs + (n - 1) * 86400000, TZ)}T${hhmm}`, TZ);

  const tripId = newId();
  const tripRef = db.collection("trips").doc(tripId);
  let code = joinCodeGen();
  for (let i = 0; i < 5; i++) {
    const exists = await db.collection("joinCodes").doc(code).get();
    if (!exists.exists) break;
    code = joinCodeGen();
  }

  const batch = db.batch();
  const created = Date.now();
  const trip: Omit<TripDoc, "id"> = {
    name: "Rajasthan Trip",
    origin: "Delhi",
    destination: "Udaipur",
    startDate,
    endDate: today,
    baseCurrency: "INR",
    timezone: TZ,
    status: "active",
    joinCode: code,
    createdBy: user.uid,
    createdAt: created,
    memberUids: [user.uid],
    adminUids: [user.uid],
    budgetMinor: 3000000,
    closedAt: null,
    isDemo: true,
    version: 1,
  };
  batch.set(tripRef, trip);
  batch.set(db.collection("joinCodes").doc(code), { tripId });

  const preTrip = startMs - 2 * 86400000;
  const members: (Omit<MemberDoc, "id"> & { id: string })[] = [
    { id: user.uid, uid: user.uid, displayName: "Aman", role: "admin", joinedAt: preTrip, leftAt: null, color: MEMBER_COLORS[0], upiId: null },
    { id: "p_riya", uid: null, displayName: "Riya", role: "member", joinedAt: preTrip + 5 * 60000, leftAt: null, color: MEMBER_COLORS[1], upiId: null },
    { id: "p_karan", uid: null, displayName: "Karan", role: "member", joinedAt: preTrip + 9 * 60000, leftAt: null, color: MEMBER_COLORS[2], upiId: null },
    { id: "p_neha", uid: null, displayName: "Neha", role: "member", joinedAt: day(4, "14:00"), leftAt: null, color: MEMBER_COLORS[3], upiId: null },
  ];
  for (const { id, ...m } of members) batch.set(tripRef.collection("members").doc(id), m);

  const stopsData: { key: string; name: string; lat: number; lng: number; arr: number | null; dep: number | null; notes: string }[] = [
    { key: "del", name: "Delhi", lat: 28.6139, lng: 77.209, arr: null, dep: day(1, "06:00"), notes: "Meet at New Delhi station, Gate 1" },
    { key: "jai", name: "Jaipur", lat: 26.9124, lng: 75.7873, arr: day(1, "11:00"), dep: day(3, "09:00"), notes: "Amber Fort, Hawa Mahal, dinner at Chokhi Dhani" },
    { key: "ajm", name: "Ajmer", lat: 26.4499, lng: 74.6399, arr: day(3, "11:30"), dep: day(3, "16:00"), notes: "Added on Day 3: Ajmer Sharif Dargah" },
    { key: "pus", name: "Pushkar", lat: 26.4897, lng: 74.5511, arr: day(3, "17:00"), dep: day(5, "08:00"), notes: "Pushkar Lake ghats, Savitri Temple sunrise" },
    { key: "udr", name: "Udaipur", lat: 24.5854, lng: 73.7125, arr: day(5, "14:00"), dep: null, notes: "Lake Pichola boat ride, City Palace" },
  ];
  const keys = generateNKeysBetween(null, null, stopsData.length);
  const ids: Record<string, string> = {};
  stopsData.forEach((s, i) => {
    const id = newId();
    ids[s.key] = id;
    const doc: Omit<StopDoc, "id"> = { name: s.name, order: keys[i], lat: s.lat, lng: s.lng, arrivalAt: s.arr, departureAt: s.dep, notes: s.notes, version: 1, updatedAt: created };
    batch.set(tripRef.collection("stops").doc(id), doc);
  });
  const legs: [string, string, TravelMode][] = [
    ["del", "jai", "train"],
    ["jai", "ajm", "car"],
    ["ajm", "pus", "car"],
    ["pus", "udr", "bus"],
  ];
  for (const [a, b, mode] of legs) {
    const doc: Omit<LegDoc, "id"> = { fromId: ids[a], toId: ids[b], mode, notes: "", version: 1, updatedAt: created };
    batch.set(tripRef.collection("legs").doc(legId(ids[a], ids[b])), doc);
  }

  const expense = (title: string, rupees: number, category: Category, paidBy: string, participants: string[], occurredAt: number, stopKey: string, fixed = false) => {
    const res = computeShares({ amountMinor: rupees * 100, splitType: "equal", participants });
    if (!res.ok) throw new Error(res.error);
    const doc: Omit<ExpenseDoc, "id"> = {
      title,
      amountMinor: rupees * 100,
      category,
      occurredAt,
      paidBy,
      splitType: "equal",
      participants,
      sharesMinor: res.value,
      overrideIds: [],
      kind: "expense",
      isFixedCost: fixed,
      stopId: ids[stopKey],
      createdBy: user.uid,
      createdAt: created,
      updatedAt: created,
      version: 1,
    };
    batch.set(tripRef.collection("expenses").doc(newId()), doc);
  };
  const [aman, riya, karan, neha] = members.map((m) => m.id);
  expense("Jaipur hotel booking (2 nights)", 9000, "stay", aman, [aman, riya, karan], day(1, "15:00"), "jai", true);
  expense("Dinner at Chokhi Dhani", 2400, "food", riya, [aman, riya, karan], day(2, "20:00"), "jai");
  expense("Scooter rental", 1200, "transport", karan, [aman, riya, karan, neha], day(4, "16:00"), "pus");

  const activity = [
    [preTrip, "Aman", "created the trip “Rajasthan Trip”"],
    [preTrip + 5 * 60000, "Riya", "joined the trip"],
    [preTrip + 9 * 60000, "Karan", "joined the trip"],
    [preTrip + 20 * 60000, "Aman", "added “Jaipur hotel booking (2 nights)” ₹9,000 paid by Aman"],
    [day(2, "20:10"), "Riya", "added “Dinner at Chokhi Dhani” ₹2,400 paid by Riya"],
    [day(3, "08:30"), "Karan", "added stop Ajmer between Jaipur and Pushkar"],
    [day(4, "14:00"), "Neha", "joined the trip"],
    [day(4, "16:05"), "Karan", "added “Scooter rental” ₹1,200 paid by Karan"],
  ] as const;
  for (const [at, actorName, text] of activity) batch.set(tripRef.collection("activity").doc(), { at, actorName, text });

  await batch.commit();
  return { tripId };
}
