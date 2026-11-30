// Milestone 2 scaffold. Aggregate typing features captured only in the app's
// composer. Raw timings are discarded after aggregation; key identities are
// never stored. Mobile browsers report keys poorly (keydown is often 229), so
// capture will use input/beforeinput/composition events.

export interface TypingFeatures {
  charCount: number;
  activeTypingMs: number;
  charsPerSecond: number;
  interEventMeanMs: number;
  interEventMedianMs: number;
  interEventVarianceMs2: number;
  pauseCount: number;
  pauseTotalMs: number;
  deletionRate: number;
  revisionRate: number;
  meanBurstLength: number;
  lastEditToSendMs: number;
  pasted: boolean;
  usedComposition: boolean;
  /** Names of features that could not be measured for this message. */
  missing: string[];
}

export interface FeatureExtractor {
  reset(): void;
  /** Aggregates, then drops raw timings. */
  finish(sendAtMonotonicMs: number): TypingFeatures;
}
