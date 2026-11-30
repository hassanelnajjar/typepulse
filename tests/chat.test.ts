import { describe, expect, it } from "vitest";
import { correctTone, markDelivered, markRead, sendMessage, unpair } from "../src/core/chat";
import { payloadFor } from "../src/core/consent";
import { SimulatedEmotionEngine, inferWithFallback, type EmotionEngine } from "../src/emotion/engine";
import { LocalDemoTransport, type KV } from "../src/transport/demo";
import type { Tone } from "../src/core/types";
import { defaultSettings } from "../src/transport/transport";

function memKV(): KV {
  const m = new Map<string, string>();
  return { get: (k) => m.get(k) ?? null, set: (k, v) => void m.set(k, v), remove: (k) => void m.delete(k) };
}

function pairedTransport(sharing = true) {
  const t = new LocalDemoTransport(memKV());
  t.update((s) => {
    s.pair = { id: "p1", members: ["A", "B"], createdAt: 0 };
    s.settings.toneSharing = { A: sharing, B: sharing };
  });
  return t;
}

const happy = (tone: Tone = "happiness") => new SimulatedEmotionEngine(() => tone);

describe("chat", () => {
  it("attaches a simulated tone only after mutual opt-in", async () => {
    const t = pairedTransport(true);
    const m = await sendMessage(t, happy(), "A", "hi");
    const stored = t.getState().messages.find((x) => x.id === m!.id)!;
    expect(stored.tone?.simulated).toBe(true);
    expect(stored.tone?.label).toBe("happiness");

    const t2 = pairedTransport(false);
    t2.update((s) => (s.settings.toneSharing.A = true)); // only one partner opted in
    await sendMessage(t2, happy(), "A", "hi");
    expect(t2.getState().messages[0].tone).toBeUndefined();
  });

  it("does not send empty messages or messages from non-members", async () => {
    const t = new LocalDemoTransport(memKV());
    expect(await sendMessage(t, happy(), "A", "hi")).toBeUndefined(); // not paired
    const p = pairedTransport();
    expect(await sendMessage(p, happy(), "A", "   ")).toBeUndefined();
  });

  it("queues while offline and sends on reconnect", async () => {
    const t = pairedTransport();
    t.setOnline("A", false);
    await sendMessage(t, happy(), "A", "later");
    expect(t.getState().messages[0].delivery).toBe("queued");
    t.setOnline("A", true);
    expect(t.getState().messages[0].delivery).toBe("sent");
  });

  it("moves sent -> delivered -> read only for the recipient", async () => {
    const t = pairedTransport();
    await sendMessage(t, happy(), "A", "hey");
    markDelivered(t);
    expect(t.getState().messages[0].delivery).toBe("delivered");
    markRead(t, "A");
    expect(t.getState().messages[0].delivery).toBe("delivered");
    markRead(t, "B");
    expect(t.getState().messages[0].delivery).toBe("read");
  });

  it("lets only the sender correct or retract tone", async () => {
    const t = pairedTransport();
    const m = await sendMessage(t, happy(), "A", "hey");
    expect(correctTone(t, "B", m!.id, "anger")).toBe(false);
    expect(correctTone(t, "A", m!.id, "neutral")).toBe(true);
    expect(t.getState().messages[0].tone).toMatchObject({ label: "neutral", correctedBySender: true });
    correctTone(t, "A", m!.id, "retract");
    expect(t.getState().messages[0].tone).toBeUndefined();
  });

  it("unpair deletes messages and turns sharing off", async () => {
    const t = pairedTransport();
    await sendMessage(t, happy(), "A", "bye");
    unpair(t);
    const s = t.getState();
    expect(s.pair).toBeUndefined();
    expect(s.messages).toHaveLength(0);
    expect(s.settings.toneSharing).toEqual({ A: false, B: false });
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

  it("hides low-confidence guesses as unknown", () => {
    const s = { ...defaultSettings(), toneSharing: { A: true, B: true } };
    const p = payloadFor(
      { label: "anger", probabilities: {}, confidence: "low", uncertainty: 0.6, abstained: false, modelVersion: "m", simulated: true },
      s,
    );
    expect(p?.label).toBe("unknown");
  });
});
