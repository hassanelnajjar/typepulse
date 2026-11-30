import type { ConfidenceBand, ToneEstimate, TonePayload } from "./types";

/** Below this, show "unclear" rather than a shaky guess. */
export const MIN_DISPLAY_CONFIDENCE: ConfidenceBand[] = ["medium", "high"];

/** Turns an engine estimate into the payload that may be shared. */
export function payloadFor(estimate: ToneEstimate | undefined, sharing: boolean): TonePayload | undefined {
  if (!estimate || !sharing) return undefined;
  const base = { modelVersion: estimate.modelVersion, simulated: estimate.simulated };
  if (estimate.abstained || estimate.label === "unknown" || !MIN_DISPLAY_CONFIDENCE.includes(estimate.confidence))
    return { label: "unknown", confidence: "low", ...base };
  return { label: estimate.label, confidence: estimate.confidence, ...base };
}
