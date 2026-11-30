import { emptyRoom, type NewMessage, type Room } from "../core/ops";
import type { AcceptResult } from "../core/pairing";
import type { Message, Tone, TonePayload, UserId } from "../core/types";
import type { ChatTransport, ViewState } from "./transport";

const TOKEN_KEY = "typepulse.server.token";
const OUTBOX_KEY = "typepulse.server.outbox";

interface Pending { msg: Message; tone?: TonePayload }

function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function store(key: string, v: unknown): void {
  try {
    if (v === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage unavailable: keep going in memory */
  }
}

/**
 * TEST SERVER TRANSPORT. Each phone is one partner. Talks to server/index.ts
 * over HTTPS (JSON + server-sent events). NOT end-to-end encrypted.
 * Messages written while offline wait in a local outbox and retry.
 */
export class TestServerTransport implements ChatTransport {
  readonly kind = "server" as const;
  private room: Room = emptyRoom();
  private me?: UserId;
  private token?: string = load<string | undefined>(TOKEN_KEY, undefined);
  private outbox: Pending[] = load<Pending[]>(OUTBOX_KEY, []);
  private connected = false;
  private es?: EventSource;
  private listeners = new Set<(s: ViewState) => void>();

  constructor() {
    this.connect();
    window.addEventListener("online", () => void this.flush());
    setInterval(() => void this.flush(), 10_000);
  }

  getState(): ViewState {
    const onServer = new Set(this.room.messages.map((m) => m.id));
    const waiting = this.outbox.filter((p) => !onServer.has(p.msg.id)).map((p) => ({ ...p.msg, tone: p.tone }));
    return {
      ...this.room,
      messages: [...this.room.messages, ...waiting],
      me: this.me,
      online: this.connected && navigator.onLine,
      outbox: waiting,
    };
  }

  subscribe(l: (s: ViewState) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  async createInvite(): Promise<void> {
    const r = await this.post("invite", {});
    if (r?.token) this.setToken(r.token, r.role);
  }

  async acceptInvite(_as: UserId, code: string): Promise<AcceptResult> {
    const r = await this.post("accept", { code });
    if (!r) return { ok: false, reason: "not_found" };
    if (r.ok && r.token) {
      this.setToken(r.token, r.role);
      return { ok: true, pair: { id: "", members: ["A", "B"], createdAt: Date.now() } };
    }
    return { ok: false, reason: r.reason ?? "not_found" };
  }

  async send(_as: UserId, m: NewMessage): Promise<void> {
    if (!this.room.pair || !this.me) return;
    this.outbox.push({ msg: { ...m, pairId: this.room.pair.id, senderId: this.me, delivery: "queued" } });
    this.saveOutbox();
    await this.flush();
  }

  async attachTone(_as: UserId, id: string, tone: TonePayload | undefined): Promise<void> {
    if (!tone) return;
    const p = this.outbox.find((x) => x.msg.id === id);
    if (p) {
      p.tone = tone;
      this.saveOutbox();
      this.emit();
    } else await this.post("tone", { id, tone });
  }

  async correctTone(_as: UserId, id: string, tone: Tone | "retract") { await this.post("correct", { id, tone }); }
  async react(_as: UserId, id: string, emoji: string) { await this.post("react", { id, emoji }); }
  async markRead(_as: UserId) {
    if (this.room.messages.some((m) => m.senderId !== this.me && m.delivery !== "read")) await this.post("read", {});
  }
  async setSharing(_as: UserId, on: boolean) { await this.post("sharing", { on }); }
  async unpair() {
    await this.post("unpair", {});
    this.clear();
  }

  /** Sends queued messages in order; stops at the first network failure. */
  private flushing = false;
  private async flush(): Promise<void> {
    if (this.flushing || !this.token) return;
    this.flushing = true;
    try {
      while (this.outbox.length) {
        const p = this.outbox[0];
        const r = await this.post("send", { id: p.msg.id, body: p.msg.body, timestamp: p.msg.timestamp }, true);
        if (r === undefined) break; // offline or server down: retry later
        if (p.tone) await this.post("tone", { id: p.msg.id, tone: p.tone }, true);
        this.outbox.shift();
        this.saveOutbox();
      }
    } finally {
      this.flushing = false;
      this.emit();
    }
  }

  private setToken(t: string, role: UserId): void {
    this.token = t;
    this.me = role;
    store(TOKEN_KEY, t);
    this.connect();
  }

  private clear(): void {
    this.token = undefined;
    this.me = undefined;
    this.room = emptyRoom();
    this.outbox = [];
    store(TOKEN_KEY, undefined);
    this.saveOutbox();
    this.es?.close();
    this.es = undefined;
    this.connected = false;
    this.emit();
  }

  private connect(): void {
    this.es?.close();
    if (!this.token) {
      this.emit();
      return;
    }
    const es = new EventSource(`./api/events?token=${encodeURIComponent(this.token)}`);
    this.es = es;
    es.onopen = () => {
      this.connected = true;
      void this.flush();
    };
    es.onmessage = (e) => {
      const data = JSON.parse(e.data);
      if (data.revoked) return this.clear();
      this.me = data.me;
      this.room = { pair: data.pair, invite: data.invite, messages: data.messages ?? [], toneSharing: data.toneSharing };
      this.connected = true;
      this.emit();
    };
    es.onerror = () => {
      this.connected = false;
      this.emit();
      // A token the server no longer knows (restart, unpair) means start over.
      void fetch("./api/read", { method: "POST", headers: { authorization: `Bearer ${this.token}` } })
        .then((r) => r.status === 401 && this.clear())
        .catch(() => {});
    };
  }

  private async post(path: string, body: unknown, quiet = false): Promise<any> {
    try {
      const r = await fetch(`./api/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
        body: JSON.stringify(body),
      });
      if (r.status === 401 && path !== "invite" && path !== "accept") {
        this.clear();
        return undefined;
      }
      if (r.status >= 500 || r.status === 429) return undefined;
      return await r.json();
    } catch {
      if (!quiet) this.emit();
      return undefined;
    }
  }

  private saveOutbox(): void {
    store(OUTBOX_KEY, this.outbox);
  }

  private emit(): void {
    const s = this.getState();
    for (const l of this.listeners) l(s);
  }
}

/** Uses the test server when this page was served by it, unless ?demo is in the URL. */
export async function serverAvailable(): Promise<boolean> {
  if (new URLSearchParams(location.search).has("demo")) return false;
  try {
    const r = await fetch("./api/health", { cache: "no-store" });
    return r.ok && (await r.json()).kind === "test-server";
  } catch {
    return false;
  }
}
