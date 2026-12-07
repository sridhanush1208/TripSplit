"use client";

import type { ReactNode } from "react";
import { useAuth } from "@/components/auth/AuthProvider";
import { SignInCard } from "@/components/auth/SignInCard";
import { Spinner } from "@/components/ui";

export function RequireAuth({ children, title, subtitle }: { children: ReactNode; title?: string; subtitle?: string }) {
  const { user, loading } = useAuth();
  if (loading)
    return (
      <div className="grid flex-1 place-items-center py-24">
        <Spinner className="h-7 w-7" />
      </div>
    );
  if (!user)
    return (
      <div className="px-4 py-12">
        <SignInCard title={title} subtitle={subtitle} />
      </div>
    );
  return <>{children}</>;
}
