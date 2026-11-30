import { payloadFor } from "./consent";
import { randomId } from "./ids";
import type { Message, Tone, UserId } from "./types";
import { inferWithFallback, type EmotionEngine } from "../emotion/engine";
import type { ChatTransport } from "../transport/transport";

export function partnerOf(u: UserId): UserId {
  return u === "A" ? "B" : "A";
}

/**
 * Sends right away, then attaches tone when inference finishes.
 * Sending never waits for the model; a slow or failed model means "unknown".
 */
export async function sendMessage(
  t: ChatTransport,
  engine: EmotionEngine,
  sender: UserId,
  text: string,
): Promise<Message | undefined> {
  const body = text.trim();
  const { pair } = t.getState();
  if (!body || !pair || !pair.members.includes(sender)) return undefined;

  const msg: Message = {
    id: randomId(),
    pairId: pair.id,
    senderId: sender,
    timestamp: Date.now(),
    body,
    delivery: t.isOnline(sender) ? "sent" : "queued",
  };
  t.update((s) => s.messages.push(msg));

  const estimate = await inferWithFallback(engine, { messageId: msg.id, text: body });
  t.update((s) => {
    const m = s.messages.find((x) => x.id === msg.id);
    if (m) m.tone = payloadFor(estimate, s.settings);
  });
  return msg;
}

/** Demo relay acknowledgement: sent -> delivered. */
export function markDelivered(t: ChatTransport): void {
  const pending = t.getState().messages.some((m) => m.delivery === "sent");
  if (pending) t.update((s) => s.messages.forEach((m) => m.delivery === "sent" && (m.delivery = "delivered")));
}

/** Recipient has the chat open: their partner's messages become read. */
export function markRead(t: ChatTransport, viewer: UserId): void {
  const unread = t
    .getState()
    .messages.some((m) => m.senderId !== viewer && (m.delivery === "sent" || m.delivery === "delivered"));
  if (unread && t.isOnline(viewer))
    t.update((s) =>
      s.messages.forEach((m) => {
        if (m.senderId !== viewer && (m.delivery === "sent" || m.delivery === "delivered")) m.delivery = "read";
      }),
    );
}

/** Only the sender may correct or retract the tone on their own message. */
export function correctTone(t: ChatTransport, user: UserId, messageId: string, tone: Tone | "retract"): boolean {
  const m = t.getState().messages.find((x) => x.id === messageId);
  if (!m || m.senderId !== user) return false;
  t.update((s) => {
    const x = s.messages.find((y) => y.id === messageId)!;
    if (tone === "retract") delete x.tone;
    else
      x.tone = {
        label: tone,
        confidence: "high",
        modelVersion: x.tone?.modelVersion ?? "sender",
        simulated: x.tone?.simulated ?? false,
        correctedBySender: true,
      };
  });
  return true;
}

/** Revokes the pair and deletes its messages from this device. */
export function unpair(t: ChatTransport): void {
  t.update((s) => {
    s.pair = undefined;
    s.invite = undefined;
    s.messages = [];
    s.settings.toneSharing = { A: false, B: false };
  });
}

/** Recipient toggles a reaction on their partner's message. */
export function toggleReaction(t: ChatTransport, user: UserId, messageId: string, emoji: string): void {
  const m = t.getState().messages.find((x) => x.id === messageId);
  if (!m || m.senderId === user) return;
  t.update((s) => {
    const x = s.messages.find((y) => y.id === messageId)!;
    x.reaction = x.reaction === emoji ? undefined : emoji;
  });
}
