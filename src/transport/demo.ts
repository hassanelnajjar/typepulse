import type { UserId } from "../core/types";
import { defaultSettings, type AppState, type ChatTransport } from "./transport";

const KEY = "typepulse.demo.v1";

export interface KV {
  get(key: string): string | null;
  set(key: string, value: string): void;
  remove(key: string): void;
}

export const browserKV: KV = {
  get: (k) => localStorage.getItem(k),
  set: (k, v) => localStorage.setItem(k, v),
  remove: (k) => localStorage.removeItem(k),
};

/**
 * LOCAL DEMO TRANSPORT. Both partners live on this one device (switch with
 * "Viewing as"). Other tabs of the same browser stay in sync through
 * BroadcastChannel. Nothing leaves the device and nothing is encrypted.
 */
export class LocalDemoTransport implements ChatTransport {
  readonly kind = "demo" as const;
  private state: AppState;
  private listeners = new Set<(s: AppState) => void>();
  private online: Record<UserId, boolean> = { A: true, B: true };
  private channel?: BroadcastChannel;

  constructor(private kv: KV = browserKV) {
    this.state = this.load();
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(KEY);
      this.channel.onmessage = () => {
        this.state = this.load();
        this.emit();
      };
    }
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: (s: AppState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  update(mutator: (s: AppState) => void): void {
    mutator(this.state);
    this.flushQueues();
    this.kv.set(KEY, JSON.stringify(this.state));
    this.channel?.postMessage("changed");
    this.emit();
  }

  setOnline(user: UserId, online: boolean): void {
    this.online[user] = online;
    this.update(() => {});
  }

  isOnline(user: UserId): boolean {
    return this.online[user];
  }

  reset(): void {
    this.kv.remove(KEY);
    this.state = this.load();
    this.channel?.postMessage("changed");
    this.emit();
  }

  /** Offline queue: queued messages go out once their sender is back online. */
  private flushQueues(): void {
    for (const m of this.state.messages) {
      if (m.delivery === "queued" && this.online[m.senderId]) m.delivery = "sent";
    }
  }

  private load(): AppState {
    try {
      const raw = this.kv.get(KEY);
      if (raw) {
        const s = JSON.parse(raw) as AppState;
        s.settings = { ...defaultSettings(), ...s.settings };
        s.messages ??= [];
        return s;
      }
    } catch {
      /* corrupted demo data: start fresh */
    }
    return { messages: [], settings: defaultSettings() };
  }

  private emit(): void {
    for (const l of this.listeners) l(this.state);
  }
}
