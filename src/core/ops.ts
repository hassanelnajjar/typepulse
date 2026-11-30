// Pure state operations shared by the on-device demo and the test server, so
// both enforce the same rules (pair membership, sender-only edits, consent).
import { acceptInvite, createInvite, type AcceptResult } from "./pairing";
import type { Invite, Message, Pair, Tone, TonePayload, UserId } from "./types";

export const MAX_BODY = 2000;
export const REACTIONS = ["♥"] as const;

export interface Room {
  invite?: Invite;
  pair?: Pair;
  messages: Message[];
  /** Each partner's own opt-in. Tone is shared only when both are true. */
  toneSharing: Record<UserId, boolean>;
}

export function emptyRoom(): Room {
  return { messages: [], toneSharing: { A: false, B: false } };
}

export function partnerOf(u: UserId): UserId {
  return u === "A" ? "B" : "A";
}

export function sharingActive(r: Room): boolean {
  return r.toneSharing.A && r.toneSharing.B;
}

export function opCreateInvite(r: Room, user: UserId, now: number): Invite | undefined {
  if (r.pair) return undefined;
  r.invite = createInvite(user, now);
  return r.invite;
}

export function opAccept(r: Room, code: string, user: UserId, now: number): AcceptResult {
  const res = acceptInvite(r.invite, code, user, r.pair, now);
  if (res.ok) {
    r.pair = res.pair;
    r.invite = undefined;
  }
  return res;
}

export interface NewMessage {
  id: string;
  body: string;
  timestamp: number;
}

export function opSend(r: Room, user: UserId, m: NewMessage, delivered = false): Message | undefined {
  const body = m.body.trim();
  if (!r.pair || !r.pair.members.includes(user)) return undefined;
  if (!body || body.length > MAX_BODY || !/^[a-f0-9]{8,64}$/.test(m.id)) return undefined;
  const existing = r.messages.find((x) => x.id === m.id);
  if (existing) return existing.senderId === user ? existing : undefined; // idempotent retry
  const msg: Message = {
    id: m.id,
    pairId: r.pair.id,
    senderId: user,
    timestamp: m.timestamp,
    body,
    delivery: delivered ? "delivered" : "sent",
  };
  r.messages.push(msg);
  return msg;
}

function own(r: Room, user: UserId, id: string): Message | undefined {
  const m = r.messages.find((x) => x.id === id);
  return m && m.senderId === user ? m : undefined;
}

/** Attach the send-time estimate. Dropped unless both partners opted in. */
export function opAttachTone(r: Room, user: UserId, id: string, tone: TonePayload | undefined): boolean {
  const m = own(r, user, id);
  if (!m || !tone || !sharingActive(r)) return false;
  m.tone = {
    label: tone.label,
    confidence: tone.confidence,
    modelVersion: String(tone.modelVersion).slice(0, 40),
    simulated: !!tone.simulated,
  };
  return true;
}

/** Only the sender may correct or retract the tone on their own message. */
export function opCorrectTone(r: Room, user: UserId, id: string, tone: Tone | "retract"): boolean {
  const m = own(r, user, id);
  if (!m) return false;
  if (tone === "retract") delete m.tone;
  else {
    if (!sharingActive(r)) return false;
    m.tone = {
      label: tone,
      confidence: "high",
      modelVersion: m.tone?.modelVersion ?? "sender",
      simulated: m.tone?.simulated ?? false,
      correctedBySender: true,
    };
  }
  return true;
}

/** Only the recipient reacts. Toggling the same emoji removes it. */
export function opReact(r: Room, user: UserId, id: string, emoji: string): boolean {
  const m = r.messages.find((x) => x.id === id);
  if (!m || m.senderId === user || !(REACTIONS as readonly string[]).includes(emoji)) return false;
  m.reaction = m.reaction === emoji ? undefined : emoji;
  return true;
}

export function opMarkDelivered(r: Room, recipient: UserId): boolean {
  let changed = false;
  for (const m of r.messages)
    if (m.senderId !== recipient && m.delivery === "sent") {
      m.delivery = "delivered";
      changed = true;
    }
  return changed;
}

export function opMarkRead(r: Room, viewer: UserId): boolean {
  let changed = false;
  for (const m of r.messages)
    if (m.senderId !== viewer && (m.delivery === "sent" || m.delivery === "delivered")) {
      m.delivery = "read";
      changed = true;
    }
  return changed;
}

export function opSetSharing(r: Room, user: UserId, on: boolean): void {
  r.toneSharing[user] = on;
}

/** Revokes the pair and deletes its messages. */
export function opUnpair(r: Room): void {
  r.pair = undefined;
  r.invite = undefined;
  r.messages = [];
  r.toneSharing = { A: false, B: false };
}
