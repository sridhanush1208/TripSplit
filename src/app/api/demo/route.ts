import { route } from "@/lib/server/http";
import { createDemoTrip } from "@/lib/server/demo";

export const POST = route(async ({ user }) => createDemoTrip(user));
