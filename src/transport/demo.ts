import {
  emptyRoom, opAccept, opAttachTone, opCorrectTone, opCreateInvite, opMarkDelivered, opMarkRead,
  opReact, opSend, opSetSharing, opUnpair, type NewMessage, type Room,
} from "../core/ops";
import type { Message, UserId } from "../core/types";
import type { ChatTransport, ViewState } from "./transport";

const KEY = "typepulse.demo.v2";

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
 * "Simulate offline" queues the viewer's messages until they go back online.
 */
export class LocalDemoTransport implements ChatTransport {
  readonly kind = "demo" as const;
  private room: Room;
  private offline: Record<UserId, boolean> = { A: false, B: false };
  private queued: Record<UserId, Message[]> = { A: [], B: [] };
  private listeners = new Set<(s: ViewState) => void>();
  private channel?: BroadcastChannel;
  viewer: UserId = "A";

  constructor(private kv: KV = browserKV) {
    this.room = this.load();
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel(KEY);
      this.channel.onmessage = () => {
        this.room = this.load();
        this.emit();
      };
    }
  }

  getState(): ViewState {
    return { ...this.room, me: this.viewer, online: !this.offline[this.viewer], outbox: this.queued[this.viewer] };
  }

  subscribe(l: (s: ViewState) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  setViewer(u: UserId): void {
    this.viewer = u;
    this.emit();
  }

  setOffline(u: UserId, off: boolean): void {
    this.offline[u] = off;
    if (!off) {
      const q = this.queued[u];
      this.queued[u] = [];
      this.commit(() => q.forEach((m) => opSend(this.room, u, m)));
    } else this.emit();
  }

  async createInvite(as: UserId) { this.commit(() => opCreateInvite(this.room, as, Date.now())); }
  async acceptInvite(as: UserId, code: string) {
    let res!: ReturnType<typeof opAccept>;
    this.commit(() => (res = opAccept(this.room, code, as, Date.now())));
    return res;
  }
  async send(as: UserId, m: NewMessage) {
    if (this.offline[as]) {
      if (this.room.pair)
        this.queued[as].push({ ...m, pairId: this.room.pair.id, senderId: as, delivery: "queued" });
      this.emit();
      return;
    }
    this.commit(() => opSend(this.room, as, m));
    // Simulated relay acknowledgement.
    setTimeout(() => this.commit(() => opMarkDelivered(this.room, as === "A" ? "B" : "A")), 400);
  }
  async attachTone(as: UserId, id: string, tone: Parameters<typeof opAttachTone>[3]) {
    const q = this.queued[as].find((m) => m.id === id);
    if (q) {
      if (tone && this.room.toneSharing.A && this.room.toneSharing.B) q.tone = tone;
      return;
    }
    this.commit(() => opAttachTone(this.room, as, id, tone));
  }
  async correctTone(as: UserId, id: string, tone: Parameters<typeof opCorrectTone>[3]) { this.commit(() => opCorrectTone(this.room, as, id, tone)); }
  async react(as: UserId, id: string, emoji: string) { this.commit(() => opReact(this.room, as, id, emoji)); }
  async markRead(as: UserId) {
    if (this.offline[as]) return;
    const copy = structuredClone(this.room);
    if (opMarkRead(copy, as)) this.commit(() => opMarkRead(this.room, as));
  }
  async setSharing(as: UserId, on: boolean) { this.commit(() => opSetSharing(this.room, as, on)); }
  async unpair() {
    this.queued = { A: [], B: [] };
    this.commit(() => opUnpair(this.room));
  }

  reset(): void {
    this.kv.remove(KEY);
    this.room = this.load();
    this.queued = { A: [], B: [] };
    this.channel?.postMessage("changed");
    this.emit();
  }

  private commit(fn: () => unknown): void {
    fn();
    this.kv.set(KEY, JSON.stringify(this.room));
    this.channel?.postMessage("changed");
    this.emit();
  }

  private load(): Room {
    try {
      const raw = this.kv.get(KEY);
      if (raw) return { ...emptyRoom(), ...(JSON.parse(raw) as Room) };
    } catch {
      /* corrupted demo data: start fresh */
    }
    return emptyRoom();
  }

  private emit(): void {
    const s = this.getState();
    for (const l of this.listeners) l(s);
  }
}
