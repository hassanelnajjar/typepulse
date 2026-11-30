import type { Settings, ToneEstimate, TonePayload } from "./types";

/** Tone travels only after mutual opt-in. Either partner can switch it off. */
export function isToneSharingActive(s: Settings): boolean {
  return s.toneSharing.A && s.toneSharing.B;
}

/** Below this, show nothing rather than a shaky guess. */
export const MIN_DISPLAY_CONFIDENCE: ToneEstimate["confidence"][] = ["medium", "high"];

export function payloadFor(estimate: ToneEstimate | undefined, s: Settings): TonePayload | undefined {
  if (!estimate || !isToneSharingActive(s)) return undefined;
  if (estimate.abstained || estimate.label === "unknown") {
    return { label: "unknown", confidence: "low", modelVersion: estimate.modelVersion, simulated: estimate.simulated };
  }
  if (!MIN_DISPLAY_CONFIDENCE.includes(estimate.confidence)) {
    return { label: "unknown", confidence: "low", modelVersion: estimate.modelVersion, simulated: estimate.simulated };
  }
  return {
    label: estimate.label,
    confidence: estimate.confidence,
    modelVersion: estimate.modelVersion,
    simulated: estimate.simulated,
  };
}
