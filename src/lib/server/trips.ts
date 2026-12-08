import { generateKeyBetween } from "fractional-indexing";
import { FieldValue, type DocumentReference, type Firestore, type Transaction } from "firebase-admin/firestore";
import { customAlphabet } from "nanoid";
import { checkParticipants, orderMembers } from "@/domain/eligibility";
import { legId, reconcileLegs } from "@/domain/route";
import { computeShares } from "@/domain/split";
import { minorToDecimalString } from "@/domain/money";
import type { Leg } from "@/domain/types";
import { adminDb } from "@/lib/firebase/admin";
import type { CreateTripInput, ExpenseInput } from "@/lib/schemas";
import { MEMBER_COLORS, type ActivityDoc, type ExpenseDoc, type LegDoc, type MemberDoc, type StopDoc, type TripDoc } from "@/lib/types";
import { HttpError, type AuthedUser } from "./http";

const joinCodeGen = customAlphabet("ABCDEFGHJKLMNPQRSTUVWXYZ23456789", 6);
export const newId = customAlphabet("0123456789abcdefghijklmnopqrstuvwxyz", 16);

export const tripRef = (db: Firestore, tripId: string) => db.collection("trips").doc(tripId);
const sub = (db: Firestore, tripId: string, name: string) => tripRef(db, tripId).collection(name);

export interface TripContext {
  trip: TripDoc;
  me: MemberDoc;
  isAdmin: boolean;
}

/** Load trip + caller's membership inside a transaction. Throws 404/403 as needed. */
export async function loadTrip(tx: Transaction, db: Firestore, tripId: string, user: AuthedUser): Promise<TripContext> {
  const snap = await tx.get(tripRef(db, tripId));
  if (!snap.exists) throw new HttpError(404, "Trip not found");
  const trip = { ...(snap.data() as TripDoc), id: snap.id };
  if (!trip.memberUids.includes(user.uid)) throw new HttpError(403, "You're not a member of this trip");
  const meSnap = await tx.get(sub(db, tripId, "members").doc(user.uid));
  if (!meSnap.exists) throw new HttpError(403, "You're not a member of this trip");
  const me = { ...(meSnap.data() as MemberDoc), id: meSnap.id };
  return { trip, me, isAdmin: trip.adminUids.includes(user.uid) };
}

/**
 * Advance the trip's ledger revision. Call in the same transaction as every write that adds, edits or
 * deletes an expense or settlement. Settle-up keys include it, so a payment key can never repeat.
 */
export function bumpLedger(tx: Transaction, db: Firestore, tripId: string, extra: Record<string, unknown> = {}) {
  tx.update(tripRef(db, tripId), { ledgerRev: FieldValue.increment(1), ...extra });
}

export function requireAdmin(ctx: TripContext) {
  if (!ctx.isAdmin) throw new HttpError(403, "Only a Trip Admin can do that");
}

export function requireOpen(ctx: TripContext) {
  if (ctx.trip.status === "closed") throw new HttpError(409, "This trip is closed. An Admin can reopen it to make changes.");
}

export function logActivity(tx: Transaction, db: Firestore, tripId: string, actorName: string, text: string) {
  const ref = sub(db, tripId, "activity").doc();
  const doc: Omit<ActivityDoc, "id"> = { actorName, text, at: Date.now() };
  tx.set(ref, doc);
}

async function readAll<T>(tx: Transaction, db: Firestore, tripId: string, name: string): Promise<T[]> {
  const snap = await tx.get(sub(db, tripId, name));
  return snap.docs.map((d) => ({ ...(d.data() as T), id: d.id }));
}

const byOrder = (a: StopDoc, b: StopDoc) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0);

// ---------------------------------------------------------------- trips

export async function createTrip(user: AuthedUser, input: CreateTripInput, extra: Partial<TripDoc> = {}) {
  const db = adminDb();
  const now = Date.now();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = joinCodeGen();
    const tripDoc = tripRef(db, newId());
    try {
      await db.runTransaction(async (tx) => {
        const codeRef = db.collection("joinCodes").doc(code);
        const existing = await tx.get(codeRef);
        if (existing.exists) throw new Error("CODE_TAKEN");
        const trip: Omit<TripDoc, "id"> = {
          name: input.name,
          origin: input.origin.name,
          destination: input.destination.name,
          startDate: input.startDate,
          endDate: input.endDate,
          baseCurrency: input.baseCurrency,
          timezone: input.timezone,
          status: "active",
          joinCode: code,
          createdBy: user.uid,
          createdAt: now,
          memberUids: [user.uid],
          adminUids: [user.uid],
          budgetMinor: null,
          closedAt: null,
          version: 1,
          ...extra,
        };
        tx.set(tripDoc, trip);
        tx.set(codeRef, { tripId: tripDoc.id });
        const me: Omit<MemberDoc, "id"> = {
          uid: user.uid,
          displayName: input.displayName,
          role: "admin",
          joinedAt: now,
          leftAt: null,
          color: MEMBER_COLORS[0],
          upiId: null,
        };
        tx.set(tripDoc.collection("members").doc(user.uid), me);
        const k1 = generateKeyBetween(null, null);
        const k2 = generateKeyBetween(k1, null);
        const s1 = newId();
        const s2 = newId();
        const stop = (name: string, order: string, lat?: number | null, lng?: number | null): Omit<StopDoc, "id"> => ({
          name,
          order,
          lat: lat ?? null,
          lng: lng ?? null,
          arrivalAt: null,
          departureAt: null,
          notes: "",
          version: 1,
          updatedAt: now,
        });
        tx.set(tripDoc.collection("stops").doc(s1), stop(input.origin.name, k1, input.origin.lat, input.origin.lng));
        tx.set(tripDoc.collection("stops").doc(s2), stop(input.destination.name, k2, input.destination.lat, input.destination.lng));
        const leg: Omit<LegDoc, "id"> = { fromId: s1, toId: s2, mode: "car", notes: "", version: 1, updatedAt: now };
        tx.set(tripDoc.collection("legs").doc(legId(s1, s2)), leg);
        logActivity(tx, db, tripDoc.id, input.displayName, `created the trip “${input.name}”`);
      });
      return { tripId: tripDoc.id, joinCode: code };
    } catch (e) {
      if (e instanceof Error && e.message === "CODE_TAKEN") continue;
      throw e;
    }
  }
  throw new HttpError(500, "Could not generate a join code, please retry");
}

// ---------------------------------------------------------------- route

function syncTripEnds(tx: Transaction, db: Firestore, ctx: TripContext, ordered: { name: string }[]) {
  if (!ordered.length) return;
  const origin = ordered[0].name;
  const destination = ordered[ordered.length - 1].name;
  if (origin !== ctx.trip.origin || destination !== ctx.trip.destination) {
    tx.update(tripRef(db, ctx.trip.id), { origin, destination });
  }
}

function applyLegChanges(tx: Transaction, db: Firestore, tripId: string, oldOrder: string[], newOrder: string[], legs: LegDoc[], uid: string) {
  const legMap: Record<string, Leg> = Object.fromEntries(legs.map((l) => [l.id, l]));
  const changes = reconcileLegs(oldOrder, newOrder, legMap);
  const now = Date.now();
  for (const l of changes.create) {
    const doc: Omit<LegDoc, "id"> = { fromId: l.fromId, toId: l.toId, mode: l.mode, notes: "", version: 1, updatedAt: now, updatedBy: uid };
    tx.set(sub(db, tripId, "legs").doc(l.id), doc);
  }
  for (const id of changes.remove) tx.delete(sub(db, tripId, "legs").doc(id));
}

export async function routeTransaction<T>(
  tripId: string,
  user: AuthedUser,
  fn: (args: { tx: Transaction; db: Firestore; ctx: TripContext; stops: StopDoc[]; legs: LegDoc[] }) => Promise<{ newStops: StopDoc[]; result: T; activity?: string }>,
): Promise<T> {
  const db = adminDb();
  return db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, tripId, user);
    requireOpen(ctx);
    const stops = (await readAll<StopDoc>(tx, db, tripId, "stops")).sort(byOrder);
    const legs = await readAll<LegDoc>(tx, db, tripId, "legs");
    const { newStops, result, activity } = await fn({ tx, db, ctx, stops, legs });
    const ordered = [...newStops].sort(byOrder);
    applyLegChanges(tx, db, tripId, stops.map((s) => s.id), ordered.map((s) => s.id), legs, user.uid);
    syncTripEnds(tx, db, ctx, ordered);
    if (activity) logActivity(tx, db, tripId, ctx.me.displayName, activity);
    return result;
  });
}

export function keyAt(stops: StopDoc[], index: number, excludeId?: string): string {
  const list = stops.filter((s) => s.id !== excludeId);
  const before = index > 0 ? list[index - 1]?.order ?? null : null;
  const after = list[index]?.order ?? null;
  return generateKeyBetween(before, after);
}

// ---------------------------------------------------------------- expenses

export function buildExpense(
  input: ExpenseInput,
  members: MemberDoc[],
  ctx: TripContext,
  previousOverrideIds: string[] = [],
): Pick<ExpenseDoc, "participants" | "sharesMinor" | "overrideIds"> {
  const byId = new Map(members.map((m) => [m.id, m]));
  if (!byId.has(input.paidBy)) throw new HttpError(400, "The payer is not part of this trip");
  const participants = orderMembers(members.filter((m) => input.participants.includes(m.id))).map((m) => m.id);
  if (participants.length !== new Set(input.participants).size) throw new HttpError(400, "Unknown person in the split");
  const check = checkParticipants({
    members,
    participants,
    occurredAt: input.occurredAt,
    actorIsAdmin: ctx.isAdmin,
    previousOverrideIds,
  });
  if (!check.ok) throw new HttpError(403, check.error ?? "Not allowed");
  const res = computeShares({
    amountMinor: input.amountMinor,
    splitType: input.splitType,
    participants,
    exactMinor: input.exactMinor,
    shares: input.shares,
    percentBp: input.percentBp,
  });
  if (!res.ok) throw new HttpError(400, humanSplitError(res.error, ctx.trip.baseCurrency));
  return { participants, sharesMinor: res.value, overrideIds: check.overrideIds };
}

function humanSplitError(code: string, currency: string): string {
  const m = /^EXACT_(SHORT|OVER):(\d+)$/.exec(code);
  if (!m) return code;
  const amt = minorToDecimalString(Number(m[2]), currency);
  return m[1] === "SHORT" ? `Exact amounts are ${currency} ${amt} short of the total` : `Exact amounts are ${currency} ${amt} over the total`;
}

export async function readMembers(tx: Transaction, db: Firestore, tripId: string) {
  return readAll<MemberDoc>(tx, db, tripId, "members");
}

export function expenseRef(db: Firestore, tripId: string, id: string): DocumentReference {
  return sub(db, tripId, "expenses").doc(id);
}

/** Record of a create request (its fingerprint and the expense it made). Kept even if the expense is deleted. */
export function expenseRequestRef(db: Firestore, tripId: string, id: string): DocumentReference {
  return sub(db, tripId, "expenseRequests").doc(id);
}

export function memberRef(db: Firestore, tripId: string, id: string): DocumentReference {
  return sub(db, tripId, "members").doc(id);
}

export function stopRef(db: Firestore, tripId: string, id: string): DocumentReference {
  return sub(db, tripId, "stops").doc(id);
}

export function legRef(db: Firestore, tripId: string, id: string): DocumentReference {
  return sub(db, tripId, "legs").doc(id);
}

export function pickColor(members: MemberDoc[]): string {
  const used = new Set(members.map((m) => m.color));
  return MEMBER_COLORS.find((c) => !used.has(c)) ?? MEMBER_COLORS[members.length % MEMBER_COLORS.length];
}

export async function readExpenses(tx: Transaction, db: Firestore, tripId: string) {
  return readAll<ExpenseDoc>(tx, db, tripId, "expenses");
}
