import type { Member, MemberId } from "./types";

/**
 * Late-joiner / early-leaver rule (timestamps, not calendar days):
 * a member is charged by default only for expenses with joinedAt <= occurredAt < leftAt.
 */
export function isEligible(member: Pick<Member, "joinedAt" | "leftAt">, occurredAt: number): boolean {
  if (occurredAt < member.joinedAt) return false;
  if (member.leftAt != null && occurredAt >= member.leftAt) return false;
  return true;
}

export type IneligibleReason = "not-joined-yet" | "already-left";

export function ineligibleReason(member: Pick<Member, "joinedAt" | "leftAt">, occurredAt: number): IneligibleReason | null {
  if (occurredAt < member.joinedAt) return "not-joined-yet";
  if (member.leftAt != null && occurredAt >= member.leftAt) return "already-left";
  return null;
}

/** Members in deterministic order: join time, then id. Used for default selection and rounding order. */
export function orderMembers<T extends Pick<Member, "id" | "joinedAt">>(members: T[]): T[] {
  return [...members].sort((a, b) => a.joinedAt - b.joinedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

export function defaultParticipants(members: Member[], occurredAt: number): MemberId[] {
  return orderMembers(members)
    .filter((m) => isEligible(m, occurredAt))
    .map((m) => m.id);
}

export interface ParticipantCheck {
  ok: boolean;
  error?: string;
  /** Ineligible participants that are included explicitly (must be approved by an Admin). */
  overrideIds: MemberId[];
}

/**
 * Validate the chosen participants (and payer) for an expense.
 * Including someone outside their membership window is allowed only for Admins, or when
 * the same override was already approved earlier (`previousOverrideIds`).
 */
export function checkParticipants(args: {
  members: Member[];
  participants: MemberId[];
  occurredAt: number;
  actorIsAdmin: boolean;
  previousOverrideIds?: MemberId[];
}): ParticipantCheck {
  const byId = new Map(args.members.map((m) => [m.id, m]));
  const overrideIds: MemberId[] = [];
  for (const id of args.participants) {
    const m = byId.get(id);
    if (!m) return { ok: false, error: "Unknown person in split", overrideIds };
    if (!isEligible(m, args.occurredAt)) overrideIds.push(id);
  }
  const previously = new Set(args.previousOverrideIds ?? []);
  const newOverrides = overrideIds.filter((id) => !previously.has(id));
  if (newOverrides.length > 0 && !args.actorIsAdmin) {
    const names = newOverrides.map((id) => byId.get(id)?.displayName ?? id).join(", ");
    return {
      ok: false,
      error: `${names} wasn't part of the trip at that time. Only a Trip Admin can include them.`,
      overrideIds,
    };
  }
  return { ok: true, overrideIds };
}
