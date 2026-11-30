import { describe, expect, it } from "vitest";
import {
  emptyRoom, opAccept, opAttachTone, opCorrectTone, opCreateInvite, opMarkDelivered, opMarkRead,
  opReact, opSend, opSetSharing, opUnpair, type Room,
} from "../src/core/ops";
import { payloadFor } from "../src/core/consent";
import { SimulatedEmotionEngine, inferWithFallback, type EmotionEngine } from "../src/emotion/engine";
import { LocalDemoTransport, type KV } from "../src/transport/demo";
import type { TonePayload } from "../src/core/types";

const id = (n: number) => n.toString(16).padStart(16, "0");
const happy: TonePayload = { label: "happiness", confidence: "high", modelVersion: "simulated-0.1", simulated: true };

function paired(sharing = true): Room {
  const r = emptyRoom();
  const inv = opCreateInvite(r, "A", 0)!;
  expect(opAccept(r, inv.code, "B", 1).ok).toBe(true);
  opSetSharing(r, "A", sharing);
  opSetSharing(r, "B", sharing);
  return r;
}

describe("room operations", () => {
  it("attaches tone only after mutual opt-in", () => {
    const r = paired(false);
    opSetSharing(r, "A", true);
    opSend(r, "A", { id: id(1), body: "hi", timestamp: 1 });
    expect(opAttachTone(r, "A", id(1), happy)).toBe(false);
    opSetSharing(r, "B", true);
    expect(opAttachTone(r, "A", id(1), happy)).toBe(true);
    expect(r.messages[0].tone?.label).toBe("happiness");
  });

  it("rejects empty, oversized, non-member and duplicate-foreign messages", () => {
    expect(opSend(emptyRoom(), "A", { id: id(1), body: "hi", timestamp: 1 })).toBeUndefined();
    const r = paired();
    expect(opSend(r, "A", { id: id(1), body: "   ", timestamp: 1 })).toBeUndefined();
    expect(opSend(r, "A", { id: id(1), body: "x".repeat(2001), timestamp: 1 })).toBeUndefined();
    expect(opSend(r, "A", { id: "bad id!", body: "x", timestamp: 1 })).toBeUndefined();
    opSend(r, "A", { id: id(2), body: "x", timestamp: 1 });
    expect(opSend(r, "B", { id: id(2), body: "steal", timestamp: 1 })).toBeUndefined();
    expect(opSend(r, "A", { id: id(2), body: "x", timestamp: 1 })).toBeDefined(); // idempotent retry
    expect(r.messages).toHaveLength(1);
  });

  it("moves sent -> delivered -> read only for the recipient", () => {
    const r = paired();
    opSend(r, "A", { id: id(1), body: "hey", timestamp: 1 });
    opMarkDelivered(r, "A");
    expect(r.messages[0].delivery).toBe("sent");
    opMarkDelivered(r, "B");
    expect(r.messages[0].delivery).toBe("delivered");
    opMarkRead(r, "A");
    expect(r.messages[0].delivery).toBe("delivered");
    opMarkRead(r, "B");
    expect(r.messages[0].delivery).toBe("read");
  });

  it("lets only the sender correct or retract, and only the recipient react", () => {
    const r = paired();
    opSend(r, "A", { id: id(1), body: "hey", timestamp: 1 });
    expect(opCorrectTone(r, "B", id(1), "anger")).toBe(false);
    expect(opCorrectTone(r, "A", id(1), "neutral")).toBe(true);
    expect(r.messages[0].tone).toMatchObject({ label: "neutral", correctedBySender: true });
    opCorrectTone(r, "A", id(1), "retract");
    expect(r.messages[0].tone).toBeUndefined();
    expect(opReact(r, "A", id(1), "♥")).toBe(false);
    expect(opReact(r, "B", id(1), "💣")).toBe(false);
    expect(opReact(r, "B", id(1), "♥")).toBe(true);
  });

  it("unpair deletes messages and turns sharing off", () => {
    const r = paired();
    opSend(r, "A", { id: id(1), body: "bye", timestamp: 1 });
    opUnpair(r);
    expect(r).toEqual(emptyRoom());
  });
});

describe("demo transport", () => {
  const memKV = (): KV => {
    const m = new Map<string, string>();
    return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v), remove: (k) => void m.delete(k) };
  };

  it("queues while offline and sends on reconnect", async () => {
    const t = new LocalDemoTransport(memKV());
    await t.createInvite("A");
    await t.acceptInvite("B", t.getState().invite!.code);
    t.setOffline("A", true);
    await t.send("A", { id: id(9), body: "later", timestamp: 1 });
    expect(t.getState().messages).toHaveLength(0);
    expect(t.getState().outbox[0].delivery).toBe("queued");
    t.setOffline("A", false);
    expect(t.getState().messages[0]).toMatchObject({ body: "later", delivery: "sent" });
  });
});

describe("emotion engine", () => {
  it("returns a full estimate shape and labels itself simulated", async () => {
    const e = await new SimulatedEmotionEngine().infer({ messageId: "x", text: "t" });
    expect(e.simulated).toBe(true);
    expect(e.modelVersion).toMatch(/^simulated/);
    if (!e.abstained) {
      const sum = Object.values(e.probabilities).reduce((a, b) => a + (b ?? 0), 0);
      expect(sum).toBeCloseTo(1, 5);
    }
  });

  it("falls back to unknown when the model is slow or throws", async () => {
    const slow: EmotionEngine = { modelVersion: "slow", simulated: false, infer: () => new Promise(() => {}) };
    const bad: EmotionEngine = { modelVersion: "bad", simulated: false, infer: () => Promise.reject(new Error("x")) };
    expect((await inferWithFallback(slow, { messageId: "1", text: "" }, 5)).label).toBe("unknown");
    expect((await inferWithFallback(bad, { messageId: "1", text: "" })).abstained).toBe(true);
  });

  it("hides low-confidence guesses as unknown and shares nothing without consent", () => {
    const est = { label: "anger" as const, probabilities: {}, confidence: "low" as const, uncertainty: 0.6, abstained: false, modelVersion: "m", simulated: true };
    expect(payloadFor(est, true)?.label).toBe("unknown");
    expect(payloadFor({ ...est, confidence: "high" }, false)).toBeUndefined();
  });
});
