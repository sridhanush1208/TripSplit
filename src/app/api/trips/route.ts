import { createTripSchema } from "@/lib/schemas";
import { parse, route } from "@/lib/server/http";
import { createTrip } from "@/lib/server/trips";

/** Create a trip: the creator becomes its first Admin; origin and destination become the first and last stops. */
export const POST = route(async ({ user, body }) => {
  const input = parse(createTripSchema, body);
  return createTrip(user, input);
});
