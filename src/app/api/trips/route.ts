import { createTripSchema } from "@/lib/schemas";
import { parse, route } from "@/lib/server/http";
import { createTrip } from "@/lib/server/trips";

export const POST = route(async ({ user, body }) => {
  const input = parse(createTripSchema, body);
  return createTrip(user, input);
});
