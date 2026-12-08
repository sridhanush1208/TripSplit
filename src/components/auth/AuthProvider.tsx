"use client";

import { GoogleAuthProvider, onAuthStateChanged, signInAnonymously, signInWithPopup, signOut as fbSignOut, updateProfile, type User } from "firebase/auth";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { clientAuth, firebaseConfigured } from "@/lib/firebase/client";

interface AuthState {
  user: User | null;
  loading: boolean;
  configured: boolean;
  displayName: string;
  signInGoogle: () => Promise<void>;
  signInGuest: (name: string) => Promise<void>;
  setName: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(firebaseConfigured);
  // Firebase updates the User object in place, so the profile name is mirrored in state to re-render on change.
  const [profileName, setProfileName] = useState<string | null>(null);

  useEffect(() => {
    if (!firebaseConfigured) return;
    return onAuthStateChanged(clientAuth(), (u) => {
      setUser(u);
      setProfileName(u?.displayName ?? null);
      setLoading(false);
    });
  }, []);

  const signInGoogle = useCallback(async () => {
    await signInWithPopup(clientAuth(), new GoogleAuthProvider());
  }, []);

  const signInGuest = useCallback(async (name: string) => {
    const cred = await signInAnonymously(clientAuth());
    await updateProfile(cred.user, { displayName: name.trim() || "Guest" });
    await cred.user.getIdToken(true);
    setProfileName(cred.user.displayName);
  }, []);

  const setName = useCallback(async (name: string) => {
    const u = clientAuth().currentUser;
    if (!u) return;
    await updateProfile(u, { displayName: name.trim() });
    setProfileName(u.displayName);
  }, []);

  const signOut = useCallback(async () => {
    await fbSignOut(clientAuth());
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      configured: firebaseConfigured,
      displayName: profileName || (user?.isAnonymous ? "Guest" : user?.email?.split("@")[0]) || "",
      signInGoogle,
      signInGuest,
      setName,
      signOut,
    }),
    [user, loading, profileName, signInGoogle, signInGuest, setName, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}
