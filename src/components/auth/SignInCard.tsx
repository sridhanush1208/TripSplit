"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button, Card, Field, Input } from "@/components/ui";
import { useAuth } from "./AuthProvider";

function GoogleIcon() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

export function SignInCard({ title = "Sign in to continue", subtitle }: { title?: string; subtitle?: string }) {
  const { signInGoogle, signInGuest, configured } = useAuth();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"google" | "guest" | null>(null);

  if (!configured) {
    return (
      <Card className="mx-auto max-w-md p-6 text-center">
        <p className="font-bold">Firebase isn&apos;t configured yet</p>
        <p className="mt-1 text-sm text-muted">Add the values from .env.example to .env.local and restart the app.</p>
      </Card>
    );
  }

  return (
    <Card className="mx-auto w-full max-w-md p-6">
      <h1 className="text-xl font-extrabold tracking-tight">{title}</h1>
      <p className="mt-1 text-sm text-muted">{subtitle ?? "Use Google, or continue as a guest with just your name."}</p>
      <Button
        variant="outline"
        size="lg"
        className="mt-5 w-full"
        loading={busy === "google"}
        onClick={async () => {
          setBusy("google");
          try {
            await signInGoogle();
          } catch (e) {
            const code = (e as { code?: string }).code;
            if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") toast.error("Google sign-in failed. Try again or continue as a guest.");
          } finally {
            setBusy(null);
          }
        }}
      >
        <GoogleIcon /> Continue with Google
      </Button>
      <div className="my-5 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-muted">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!name.trim()) return;
          setBusy("guest");
          try {
            await signInGuest(name);
          } catch {
            toast.error("Couldn't sign you in. Check your connection and try again.");
          } finally {
            setBusy(null);
          }
        }}
      >
        <Field label="Your name" htmlFor="guest-name">
          <Input id="guest-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Riya" maxLength={40} autoComplete="given-name" />
        </Field>
        <Button type="submit" size="lg" className="mt-3 w-full" disabled={!name.trim()} loading={busy === "guest"}>
          Continue as guest
        </Button>
      </form>
    </Card>
  );
}
