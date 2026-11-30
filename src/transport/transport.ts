import type { AcceptResult } from "../core/pairing";
import type { Room, NewMessage } from "../core/ops";
import type { Message, Tone, TonePayload, UserId } from "../core/types";

/** What the UI renders. */
export interface ViewState extends Room {
  /** Who this device is. In demo mode the viewer can switch between A and B. */
  me?: UserId;
  online: boolean;
  /** Messages written while offline, not yet accepted by the server. */
  outbox: Message[];
}

/**
 * Replaceable chat transport.
 * - LocalDemoTransport: both partners on one device, nothing leaves it.
 * - TestServerTransport: two phones via the small unencrypted test server.
 * A production backend must add real accounts, E2EE and persistent storage.
 */
export interface ChatTransport {
  readonly kind: "demo" | "server";
  getState(): ViewState;
  subscribe(listener: (s: ViewState) => void): () => void;
  createInvite(as: UserId): Promise<void>;
  acceptInvite(as: UserId, code: string): Promise<AcceptResult>;
  send(as: UserId, m: NewMessage): Promise<void>;
  attachTone(as: UserId, id: string, tone: TonePayload | undefined): Promise<void>;
  correctTone(as: UserId, id: string, tone: Tone | "retract"): Promise<void>;
  react(as: UserId, id: string, emoji: string): Promise<void>;
  markRead(as: UserId): Promise<void>;
  setSharing(as: UserId, on: boolean): Promise<void>;
  unpair(as: UserId): Promise<void>;
}
