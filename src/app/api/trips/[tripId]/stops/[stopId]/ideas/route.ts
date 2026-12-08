import { FieldValue } from "firebase-admin/firestore";
import { formatInTz } from "@/domain/time";
import { adminDb } from "@/lib/firebase/admin";
import type { IdeasResponse, StopIdeas } from "@/lib/ideas";
import { HttpError, route } from "@/lib/server/http";
import { cacheKey, generateIdeas, geminiModel } from "@/lib/server/gemini";
import { tripRef } from "@/lib/server/trips";
import type { StopDoc, TripDoc } from "@/lib/types";

export const maxDuration = 40;

const DAILY_LIMIT = 40; // fresh AI generations per user per day; cached answers are free

/**
 * POST /api/trips/:tripId/stops/:stopId/ideas
 * Places to visit, local food and tips for one stop, from Gemini. Members only.
 * Answers are cached in Firestore (aiCache) so repeat views cost no AI quota.
 * Suggestions only: nothing here touches expenses, balances or settlement.
 */
/**
 * Gemini "places & food ideas" for one stop, from its location, month and planned stay. Members only.
 * Answers are cached in Firestore (repeat requests are free) and fresh generations are capped per user per
 * day. Suggestions only: nothing here touches money or the route.
 */
export const POST = route(async ({ user, params, body }): Promise<IdeasResponse> => {
  const db = adminDb();
  const tripSnap = await tripRef(db, params.tripId).get();
  if (!tripSnap.exists) throw new HttpError(404, "Trip not found");
  const trip = tripSnap.data() as TripDoc;
  if (!trip.memberUids.includes(user.uid)) throw new HttpError(403, "You're not a member of this trip");
  const stopSnap = await tripRef(db, params.tripId).collection("stops").doc(params.stopId).get();
  if (!stopSnap.exists) throw new HttpError(404, "This stop was removed");
  const stop = stopSnap.data() as StopDoc;

  const when = stop.arrivalAt ?? Date.parse(`${trip.startDate}T12:00:00Z`);
  const input = {
    place: stop.name,
    region: `${trip.origin} to ${trip.destination}`,
    month: formatInTz(when, trip.timezone, { month: "long" }),
    stayHours: stop.arrivalAt != null && stop.departureAt != null ? (stop.departureAt - stop.arrivalAt) / 3_600_000 : null,
  };
  const model = geminiModel();
  const cacheRef = db.collection("aiCache").doc(cacheKey(model, input, stop.lat ?? null, stop.lng ?? null));
  const refresh = (body as { refresh?: boolean } | undefined)?.refresh === true;

  if (!refresh) {
    const hit = await cacheRef.get();
    if (hit.exists) return { ideas: hit.data()!.ideas as StopIdeas, cached: true, model };
  }

  const day = new Date().toISOString().slice(0, 10);
  const usageRef = db.collection("aiUsage").doc(`${user.uid}_${day}`);
  const used = ((await usageRef.get()).data()?.count as number | undefined) ?? 0;
  if (used >= DAILY_LIMIT) throw new HttpError(429, "You've reached today's limit for fresh AI suggestions. Saved suggestions still work.");

  const ideas = await generateIdeas(input);
  await Promise.all([
    cacheRef.set({ ideas, place: input.place, model, createdAt: Date.now() }),
    usageRef.set({ count: FieldValue.increment(1), uid: user.uid, day }, { merge: true }),
  ]);
  return { ideas, cached: false, model };
});
