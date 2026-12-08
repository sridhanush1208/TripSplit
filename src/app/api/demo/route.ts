import { route } from "@/lib/server/http";
import { createDemoTrip } from "@/lib/server/demo";

/** Create a private copy of the Rajasthan sample trip for the signed-in user (each visitor gets their own, so evaluators never overwrite each other). */
export const POST = route(async ({ user }) => createDemoTrip(user));
