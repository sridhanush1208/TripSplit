"use client";

import { FlaskConical, LogOut } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { Logo } from "@/components/icons";
import { Avatar, Button } from "@/components/ui";

export function AppHeader() {
  const { user, displayName, signOut } = useAuth();
  const router = useRouter();
  return (
    <header className="no-print sticky top-0 z-40 border-b border-line bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4">
        <Link href={user ? "/trips" : "/"} aria-label="TripSplit home">
          <Logo />
        </Link>
        <nav className="flex items-center gap-1">
          <Link href="/lab" className="hidden items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold text-muted hover:bg-canvas hover:text-ink sm:inline-flex">
            <FlaskConical className="h-4 w-4" /> Edge-Case Lab
          </Link>
          {user && (
            <>
              <Link href="/trips" className="rounded-lg px-3 py-1.5 text-sm font-semibold text-muted hover:bg-canvas hover:text-ink">
                My trips
              </Link>
              <span className="ml-1 hidden items-center gap-2 sm:flex" title={user.isAnonymous ? "Guest account" : (user.email ?? "")}>
                <Avatar name={displayName || "?"} size={28} color="#2F2A8E" />
                <span className="max-w-28 truncate text-sm font-semibold">{displayName}</span>
              </span>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Sign out"
                title="Sign out"
                onClick={async () => {
                  await signOut();
                  router.push("/");
                }}
              >
                <LogOut className="h-4 w-4" />
              </Button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
