import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase/admin";
import { updateMemberSchema } from "@/lib/schemas";
import { HttpError, parse, route } from "@/lib/server/http";
import { loadTrip, logActivity, memberRef, tripRef } from "@/lib/server/trips";
import type { MemberDoc } from "@/lib/types";

/**
 * Update a member. Anyone may rename themselves; only an Admin can change roles or join/leave times.
 * Join and leave are validated as a pair on their final values. Saved expense shares are never rewritten;
 * the client lists affected expenses for the Admin to review. A trip always keeps at least one Admin.
 */
export const PATCH = route(async ({ user, params, body }) => {
  const input = parse(updateMemberSchema, body);
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    const ref = memberRef(db, params.tripId, params.memberId);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpError(404, "Person not found");
    const target = { ...(snap.data() as MemberDoc), id: snap.id };
    const isSelf = target.id === ctx.me.id;
    const adminOnly = input.role !== undefined || input.joinedAt !== undefined || input.leftAt !== undefined;
    if (adminOnly && !ctx.isAdmin) throw new HttpError(403, "Only a Trip Admin can change roles or join/leave times");
    if (!isSelf && !ctx.isAdmin) throw new HttpError(403, "You can only edit your own profile");
    if (adminOnly && ctx.trip.status === "closed") throw new HttpError(409, "Reopen the trip to change membership");

    if (input.joinedAt !== undefined || input.leftAt !== undefined) {
      const finalJoined = input.joinedAt ?? target.joinedAt;
      const finalLeft = input.leftAt !== undefined ? input.leftAt : (target.leftAt ?? null);
      if (finalLeft != null && finalLeft <= finalJoined) throw new HttpError(400, "Leave time must be after the join time");
    }
    const update: Record<string, unknown> = {};
    const notes: string[] = [];
    if (input.displayName !== undefined) update.displayName = input.displayName;
    if (input.upiId !== undefined) update.upiId = input.upiId || null;
    if (input.joinedAt !== undefined) {
      update.joinedAt = input.joinedAt;
      notes.push("join time");
    }
    if (input.leftAt !== undefined) {
      update.leftAt = input.leftAt;
      notes.push(input.leftAt === null ? "marked as active again" : "marked as left");
    }
    if (input.role !== undefined && input.role !== target.role) {
      if (!target.uid) throw new HttpError(400, "Only people with an account can be Admins");
      if (input.role === "member" && ctx.trip.adminUids.length <= 1 && ctx.trip.adminUids.includes(target.uid)) {
        throw new HttpError(409, "A trip needs at least one Admin. Promote someone else first.");
      }
      update.role = input.role;
      tx.update(tripRef(db, params.tripId), {
        adminUids: input.role === "admin" ? FieldValue.arrayUnion(target.uid) : FieldValue.arrayRemove(target.uid),
      });
      notes.push(input.role === "admin" ? "made Admin" : "made Member");
    }
    tx.update(ref, update);
    if (notes.length) logActivity(tx, db, params.tripId, ctx.me.displayName, `updated ${target.displayName}: ${notes.join(", ")}`);
  });
  return { ok: true };
});
