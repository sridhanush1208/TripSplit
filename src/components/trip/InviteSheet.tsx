"use client";

import { Check, Copy, Share2 } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button, Sheet } from "@/components/ui";
import { useTrip } from "./TripProvider";

export function InviteSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { trip } = useTrip();
  const [qr, setQr] = useState<string | null>(null);
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const link = typeof window !== "undefined" ? `${window.location.origin}/join/${trip.joinCode}` : "";

  useEffect(() => {
    if (!open || !link) return;
    QRCode.toDataURL(link, { margin: 1, width: 360, color: { dark: "#17134b", light: "#ffffff" } })
      .then(setQr)
      .catch(() => setQr(null));
  }, [open, link]);

  const copy = async (text: string, what: "link" | "code") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1500);
    } catch {
      toast.error("Couldn't copy. Long-press to copy instead.");
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Invite friends">
      <div className="text-center">
        <p className="text-sm text-muted">Anyone with this link or code can join. Their join time is recorded, so they won&apos;t be charged for earlier expenses.</p>
        {/* eslint-disable-next-line @next/next/no-img-element -- generated data URL */}
        {qr && <img src={qr} alt="QR code for the invite link" className="mx-auto mt-4 h-48 w-48 rounded-2xl border border-line" />}
        <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-muted">Join code</p>
        <button onClick={() => copy(trip.joinCode, "code")} className="mt-1 font-mono text-3xl font-extrabold tracking-[0.3em] text-brand-800">
          {trip.joinCode}
        </button>
        <div className="mt-4 flex items-center gap-2 rounded-xl border border-line bg-canvas p-1.5 pl-3 text-left">
          <span className="min-w-0 flex-1 truncate text-sm">{link}</span>
          <Button size="sm" variant="outline" onClick={() => copy(link, "link")}>
            {copied === "link" ? <Check className="h-4 w-4 text-pos" /> : <Copy className="h-4 w-4" />} Copy
          </Button>
        </div>
        {typeof navigator !== "undefined" && "share" in navigator && (
          <Button
            className="mt-3 w-full"
            onClick={() => navigator.share({ title: `Join ${trip.name} on TripSplit`, text: `Join our trip "${trip.name}" on TripSplit (code ${trip.joinCode})`, url: link }).catch(() => {})}
          >
            <Share2 className="h-4 w-4" /> Share invite
          </Button>
        )}
      </div>
    </Sheet>
  );
}
