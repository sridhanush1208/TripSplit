import { ZodError, type ZodType } from "zod";
import { adminAuth } from "@/lib/firebase/admin";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public data?: unknown,
  ) {
    super(message);
  }
}

export interface AuthedUser {
  uid: string;
  name: string | null;
  anonymous: boolean;
}

async function verify(req: Request): Promise<AuthedUser> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) throw new HttpError(401, "Please sign in first");
  try {
    const decoded = await adminAuth().verifyIdToken(token);
    return {
      uid: decoded.uid,
      name: (decoded.name as string | undefined) ?? null,
      anonymous: decoded.firebase?.sign_in_provider === "anonymous",
    };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    console.error("verifyIdToken failed:", err.code ?? "unknown", (err.message ?? "").slice(0, 300));
    throw new HttpError(401, "Your session expired. Please sign in again.");
  }
}

type Ctx = { params: Promise<Record<string, string>> };

/** Wraps a route handler with auth, JSON parsing and uniform error responses. */
export function route<T>(fn: (args: { req: Request; user: AuthedUser; params: Record<string, string>; body: unknown }) => Promise<T>) {
  return async (req: Request, ctx: Ctx) => {
    try {
      const user = await verify(req);
      const params = ctx?.params ? await ctx.params : {};
      let body: unknown = undefined;
      if (req.method !== "GET" && req.method !== "DELETE") {
        const text = await req.text();
        body = text ? JSON.parse(text) : {};
      }
      const result = await fn({ req, user, params, body });
      return Response.json(result ?? { ok: true });
    } catch (err) {
      if (err instanceof HttpError) {
        return Response.json({ error: err.message, data: err.data ?? null }, { status: err.status });
      }
      if (err instanceof ZodError) {
        const msg = err.issues[0]?.message ?? "Invalid input";
        return Response.json({ error: msg, issues: err.issues }, { status: 400 });
      }
      if (err instanceof SyntaxError) {
        return Response.json({ error: "Invalid JSON body" }, { status: 400 });
      }
      console.error(err);
      return Response.json({ error: "Something went wrong on our side. Please try again." }, { status: 500 });
    }
  };
}

/** Deletes must say which version the screen showed (`?baseVersion=N`), so a stale screen can't delete newer edits. */
export function requireBaseVersion(req: Request): number {
  const raw = new URL(req.url).searchParams.get("baseVersion");
  const v = raw == null ? NaN : Number(raw);
  if (!Number.isInteger(v) || v < 1) throw new HttpError(400, "Missing the version you're deleting (baseVersion)");
  return v;
}

export function parse<T>(schema: ZodType<T>, body: unknown): T {
  return schema.parse(body);
}
