import { adminDb } from "@/lib/firebase/admin";
import { joinSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { logActivity, memberRef, pickColor, readMembers, tripRef } from "@/lib/server/trips";
import type { MemberDoc, TripDoc } from "@/lib/types";
import { FieldValue } from "firebase-admin/firestore";

async function findTrip(code: string) {
  const db = adminDb();
  const codeSnap = await db.collection("joinCodes").doc(code.toUpperCase()).get();
  if (!codeSnap.exists) throw new HttpError(404, "That invite code doesn't match any trip");
  return codeSnap.data()!.tripId as string;
}

/** Preview the trip behind an invite code (name, route, dates, members) before joining. Any signed-in user. */
export const GET = route(async ({ user, params }) => {
  const db = adminDb();
  const tripId = await findTrip(params.code);
  const [snap, members] = await Promise.all([tripRef(db, tripId).get(), tripRef(db, tripId).collection("members").get()]);
  if (!snap.exists) throw new HttpError(404, "Trip not found");
  const t = snap.data() as TripDoc;
  return {
    tripId,
    name: t.name,
    origin: t.origin,
    destination: t.destination,
    startDate: t.startDate,
    endDate: t.endDate,
    status: t.status,
    memberNames: members.docs.map((d) => (d.data() as MemberDoc).displayName),
    alreadyMember: t.memberUids.includes(user.uid),
  };
});

/**
 * Join the trip behind an invite code. The server records the join time (it decides which expenses the
 * new member shares by default). Joining twice is a no-op; closed trips can't be joined.
 */
export const POST = route(async ({ user, params, body }) => {
  const { displayName } = parse(joinSchema, body);
  const db = adminDb();
  const tripId = await findTrip(params.code);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(tripRef(db, tripId));
    if (!snap.exists) throw new HttpError(404, "Trip not found");
    const trip = snap.data() as TripDoc;
    if (trip.memberUids.includes(user.uid)) return;
    if (trip.status === "closed") throw new HttpError(409, "This trip is already closed");
    const members = await readMembers(tx, db, tripId);
    const now = Date.now();
    const doc: Omit<MemberDoc, "id"> = {
      uid: user.uid,
      displayName,
      role: "member",
      joinedAt: now,
      leftAt: null,
      color: pickColor(members),
      upiId: null,
    };
    tx.set(memberRef(db, tripId, user.uid), doc);
    tx.update(tripRef(db, tripId), { memberUids: FieldValue.arrayUnion(user.uid) });
    logActivity(tx, db, tripId, displayName, "joined the trip");
  });
  return { tripId };
});
