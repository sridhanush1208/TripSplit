import type { Expense, Leg, Member, Stop } from "@/domain/types";

export type TripStatus = "active" | "closed";

export interface TripDoc {
  id: string;
  name: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  baseCurrency: string;
  timezone: string;
  status: TripStatus;
  joinCode: string;
  createdBy: string;
  createdAt: number;
  memberUids: string[];
  adminUids: string[];
  budgetMinor?: number | null;
  closedAt?: number | null;
  isDemo?: boolean;
  /** Increases (server-side, in the same transaction) on every expense or settlement change. */
  ledgerRev?: number;
  version: number;
}

export interface MemberDoc extends Member {
  uid: string | null;
  color: string;
  upiId?: string | null;
}

export interface StopDoc extends Stop {
  version: number;
  updatedAt?: number;
  updatedBy?: string;
}

export interface LegDoc extends Leg {
  version: number;
  updatedAt?: number;
  updatedBy?: string;
}

export interface ExpenseDoc extends Expense {
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
  version: number;
  exactMinor?: Record<string, number>;
  shares?: Record<string, number>;
  percentBp?: Record<string, number>;
}

export interface ActivityDoc {
  id: string;
  actorName: string;
  text: string;
  at: number;
}

export const MEMBER_COLORS = ["#4F46E5", "#F97316", "#0EA5E9", "#10B981", "#E11D48", "#A855F7", "#EAB308", "#14B8A6", "#64748B", "#DB2777"];
