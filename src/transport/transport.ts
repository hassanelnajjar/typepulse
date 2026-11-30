import type { Invite, Message, Pair, Settings, UserId } from "../core/types";

/** Everything the UI reads. A real backend would keep most of this server-side. */
export interface AppState {
  invite?: Invite;
  pair?: Pair;
  messages: Message[];
  settings: Settings;
}

/**
 * Replaceable chat transport. Milestone 1 ships LocalDemoTransport only.
 * A realtime backend (milestone 5) must enforce auth, pair membership,
 * rate limits, revocation and deletion server-side.
 */
export interface ChatTransport {
  readonly kind: "demo" | "remote";
  getState(): AppState;
  subscribe(listener: (s: AppState) => void): () => void;
  update(mutator: (s: AppState) => void): void;
  setOnline(user: UserId, online: boolean): void;
  isOnline(user: UserId): boolean;
}

export function defaultSettings(): Settings {
  return { toneSharing: { A: false, B: false }, reducedMotion: "system", lang: "en" };
}
