import { inviteCode, randomId } from "./ids";
import type { Invite, Pair, UserId } from "./types";

export const INVITE_TTL_MS = 10 * 60 * 1000;

export type AcceptResult =
  | { ok: true; pair: Pair }
  | { ok: false; reason: "not_found" | "expired" | "self" | "already_paired" };

export function createInvite(createdBy: UserId, now: number): Invite {
  return {
    code: inviteCode(),
    pairIdCandidate: randomId(),
    createdBy,
    expiresAt: now + INVITE_TTL_MS,
  };
}

export function isExpired(invite: Invite, now: number): boolean {
  return now >= invite.expiresAt;
}

/** Exactly two members; an expired or self-accepted invite never pairs. */
export function acceptInvite(
  invite: Invite | undefined,
  code: string,
  acceptor: UserId,
  existingPair: Pair | undefined,
  now: number,
): AcceptResult {
  if (existingPair) return { ok: false, reason: "already_paired" };
  if (!invite || invite.code !== code.trim().toUpperCase())
    return { ok: false, reason: "not_found" };
  if (isExpired(invite, now)) return { ok: false, reason: "expired" };
  if (invite.createdBy === acceptor) return { ok: false, reason: "self" };
  return {
    ok: true,
    pair: { id: invite.pairIdCandidate, members: [invite.createdBy, acceptor], createdAt: now },
  };
}

export function isMember(pair: Pair | undefined, user: UserId): boolean {
  return !!pair && pair.members.includes(user);
}
