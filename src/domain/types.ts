// Core domain types. Pure data, no Firebase imports.
// All money is integer minor units (e.g. paise). All instants are epoch milliseconds (UTC).

export type MemberId = string;

export type Role = "admin" | "member";

export interface Member {
  id: MemberId;
  displayName: string;
  role: Role;
  /** Epoch ms when the member joined the trip. */
  joinedAt: number;
  /** Epoch ms from which the member is no longer part of the trip, or null. */
  leftAt: number | null;
  uid?: string | null;
  color?: string;
  upiId?: string | null;
}

export const CATEGORIES = ["stay", "food", "transport", "activities", "shopping", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const SPLIT_TYPES = ["equal", "exact", "shares", "percent"] as const;
export type SplitType = (typeof SPLIT_TYPES)[number];

export type ExpenseKind = "expense" | "settlement";

export interface Expense {
  id: string;
  title: string;
  amountMinor: number;
  category: Category;
  occurredAt: number;
  paidBy: MemberId;
  splitType: SplitType;
  participants: MemberId[];
  /** Final saved share per participant. Always sums to amountMinor. */
  sharesMinor: Record<MemberId, number>;
  kind: ExpenseKind;
  isFixedCost?: boolean;
  overrideIds?: MemberId[];
  stopId?: string | null;
}

export const TRAVEL_MODES = ["car", "bus", "train", "flight", "bike", "walk", "ferry", "other"] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

export interface Stop {
  id: string;
  name: string;
  order: string;
  lat?: number | null;
  lng?: number | null;
  arrivalAt?: number | null;
  departureAt?: number | null;
  notes?: string;
}

export interface Leg {
  id: string;
  fromId: string;
  toId: string;
  mode: TravelMode;
  notes?: string;
}

export interface Transfer {
  from: MemberId;
  to: MemberId;
  amountMinor: number;
}
