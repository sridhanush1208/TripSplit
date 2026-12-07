import { adminDb } from "@/lib/firebase/admin";
import { addMemberSchema } from "@/lib/schemas";
import { parse, route } from "@/lib/server/http";
import { loadTrip, logActivity, memberRef, newId, pickColor, readMembers, requireAdmin, requireOpen } from "@/lib/server/trips";
import type { MemberDoc } from "@/lib/types";

/** Admin adds a person who doesn't use the app (placeholder member). */
export const POST = route(async ({ user, params, body }) => {
  const input = parse(addMemberSchema, body);
  const db = adminDb();
  const id = `p_${newId()}`;
  await db.runTransaction(async (tx) => {
    const ctx = await loadTrip(tx, db, params.tripId, user);
    requireAdmin(ctx);
    requireOpen(ctx);
    const members = await readMembers(tx, db, params.tripId);
    const doc: Omit<MemberDoc, "id"> = {
      uid: null,
      displayName: input.displayName,
      role: "member",
      joinedAt: input.joinedAt ?? Date.now(),
      leftAt: null,
      color: pickColor(members),
      upiId: null,
    };
    tx.set(memberRef(db, params.tripId, id), doc);
    logActivity(tx, db, params.tripId, ctx.me.displayName, `added ${input.displayName} to the trip`);
  });
  return { memberId: id };
});
