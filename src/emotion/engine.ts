import { TONES, type ConfidenceBand, type Tone, type ToneEstimate } from "../core/types";
import type { TypingFeatures } from "./features";

export interface EmotionInput {
  messageId: string;
  text: string;
  features?: TypingFeatures;
}

/** Runs once per message at send time, on device. Must never block sending. */
export interface EmotionEngine {
  readonly modelVersion: string;
  readonly simulated: boolean;
  infer(input: EmotionInput): Promise<ToneEstimate>;
}

/**
 * SIMULATED ENGINE, FOR UI TESTING ONLY.
 * It does not measure anything about the sender. It picks a tone from a hash
 * of the message id (or a forced tone chosen in demo controls) so screens can
 * be exercised before any real labeled data or trained model exists.
 */
export class SimulatedEmotionEngine implements EmotionEngine {
  readonly modelVersion = "simulated-0.1";
  readonly simulated = true;
  constructor(private forced: () => Tone | "auto" = () => "auto") {}

  async infer(input: EmotionInput): Promise<ToneEstimate> {
    const forced = this.forced();
    const h = hash(input.messageId);
    const label: Tone = forced === "auto" ? TONES[h % TONES.length] : forced;
    if (label === "unknown") {
      return {
        label, probabilities: {}, confidence: "low", uncertainty: 1,
        abstained: true, modelVersion: this.modelVersion, simulated: true,
      };
    }
    // A tone forced from the demo picker is always shown; "auto" varies confidence
    // so the low-confidence (hidden as unclear) path gets exercised too.
    const top = forced === "auto" ? 0.55 + ((h >> 4) % 35) / 100 : 0.85;
    const rest = (1 - top) / (TONES.length - 2);
    const probabilities: Partial<Record<Tone, number>> = {};
    for (const t of TONES) if (t !== "unknown") probabilities[t] = t === label ? top : rest;
    const confidence: ConfidenceBand = top >= 0.75 ? "high" : top >= 0.6 ? "medium" : "low";
    return {
      label, probabilities, confidence, uncertainty: 1 - top,
      abstained: false, modelVersion: this.modelVersion, simulated: true,
    };
  }
}

/** Wraps an engine so a slow or failing model falls back to "unknown". */
export async function inferWithFallback(
  engine: EmotionEngine,
  input: EmotionInput,
  timeoutMs = 50,
): Promise<ToneEstimate> {
  const fallback: ToneEstimate = {
    label: "unknown", probabilities: {}, confidence: "low", uncertainty: 1,
    abstained: true, modelVersion: engine.modelVersion, simulated: engine.simulated,
  };
  try {
    return await Promise.race([
      engine.infer(input),
      new Promise<ToneEstimate>((r) => setTimeout(() => r(fallback), timeoutMs)),
    ]);
  } catch {
    return fallback;
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
