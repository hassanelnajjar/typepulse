// Core data model. Shapes follow the spec's message schema so a real backend
// and end-to-end encryption can replace the demo pieces later.

export type UserId = "A" | "B";

export const TONES = [
  "neutral",
  "anger",
  "sadness",
  "happiness",
  "affection",
  "excitement",
  "unknown",
] as const;
export type Tone = (typeof TONES)[number];

export type ConfidenceBand = "low" | "medium" | "high";

/** Result of one inference, run once at send time. */
export interface ToneEstimate {
  label: Tone;
  /** Probability per tone (sums to ~1). Empty when the engine abstained. */
  probabilities: Partial<Record<Tone, number>>;
  confidence: ConfidenceBand;
  /** 0 = certain, 1 = no idea. */
  uncertainty: number;
  abstained: boolean;
  modelVersion: string;
  /** True for the simulated engine. The UI must say so. */
  simulated: boolean;
}

/** Tone data attached to a message. In production this is encrypted. */
export interface TonePayload {
  label: Tone;
  confidence: ConfidenceBand;
  modelVersion: string;
  simulated: boolean;
  /** Set when the sender corrected the estimate. */
  correctedBySender?: boolean;
}

export type DeliveryState = "queued" | "sent" | "delivered" | "read";

export interface Message {
  id: string;
  pairId: string;
  senderId: UserId;
  /** Monotonic-ish ordering key (ms since epoch) for display. */
  timestamp: number;
  /**
   * DEMO ONLY: plaintext in place of ciphertext. Not encrypted.
   * Milestone 5 replaces this with ciphertext from a vetted E2EE library.
   */
  body: string;
  delivery: DeliveryState;
  /** Optional single emoji reaction from the recipient. */
  reaction?: string;
  /** Absent when sharing is off, retracted, or inference abstained. */
  tone?: TonePayload;
}

export interface Invite {
  code: string;
  pairIdCandidate: string;
  createdBy: UserId;
  expiresAt: number;
}

export interface Pair {
  id: string;
  members: [UserId, UserId];
  createdAt: number;
}

export interface Settings {
  /** Each partner's own opt-in. Tone is shared only when both are true. */
  toneSharing: Record<UserId, boolean>;
  reducedMotion: "system" | "on" | "off";
  lang: "en" | "ar";
}
