// TypePulse TEST SERVER. For trying the prototype on two phones only.
// - NOT end-to-end encrypted: the server can read messages. Do not use for real private chats.
// - Keeps everything in memory (optionally a JSON file via DATA_FILE). A restart can wipe it.
// - No accounts: a random device token, issued at pairing, is the only credential.
// No dependencies beyond Node's standard library.
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile, stat, writeFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import {
  emptyRoom, opAccept, opAttachTone, opCorrectTone, opCreateInvite, opMarkDelivered, opMarkRead,
  opReact, opSend, opSetSharing, opUnpair, partnerOf, type Room,
} from "../src/core/ops";
import { isExpired } from "../src/core/pairing";
import { TONES, type ConfidenceBand, type Tone, type TonePayload, type UserId } from "../src/core/types";

const PORT = Number(process.env.PORT ?? 8787);
const STATIC_DIR = resolve(process.env.STATIC_DIR ?? "dist");
const DATA_FILE = process.env.DATA_FILE;
const ROOM_IDLE_MS = 14 * 24 * 3600 * 1000;

interface ServerRoom extends Room {
  id: string;
  tokens: Partial<Record<UserId, string>>;
  lastActive: number;
}
interface Conn { res: ServerResponse; role: UserId }

const rooms = new Map<string, ServerRoom>();
const tokens = new Map<string, { roomId: string; role: UserId }>();
const conns = new Map<string, Set<Conn>>();

// ---------- persistence (optional) ----------
function rebuildIndexes(): void {
  tokens.clear();
  for (const r of rooms.values())
    for (const role of ["A", "B"] as const) if (r.tokens[role]) tokens.set(r.tokens[role]!, { roomId: r.id, role });
}
if (DATA_FILE && existsSync(DATA_FILE)) {
  try {
    for (const r of JSON.parse(readFileSync(DATA_FILE, "utf8")) as ServerRoom[]) rooms.set(r.id, r);
    rebuildIndexes();
  } catch (e) {
    console.error("could not load DATA_FILE, starting empty", (e as Error).message);
  }
}
let saveTimer: NodeJS.Timeout | undefined;
function save(): void {
  if (!DATA_FILE) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void writeFile(DATA_FILE, JSON.stringify([...rooms.values()])).catch(() => {}), 1000);
}

// ---------- helpers ----------
const token = () => randomBytes(24).toString("base64url");

function view(r: ServerRoom, me: UserId) {
  return {
    me,
    pair: r.pair,
    // Only the creator sees their pending invite code.
    invite: r.invite && r.invite.createdBy === me ? r.invite : undefined,
    messages: r.messages,
    toneSharing: r.toneSharing,
  };
}

function broadcast(r: ServerRoom): void {
  r.lastActive = Date.now();
  save();
  for (const c of conns.get(r.id) ?? []) c.res.write(`data: ${JSON.stringify(view(r, c.role))}\n\n`);
}

function online(r: ServerRoom, role: UserId): boolean {
  return [...(conns.get(r.id) ?? [])].some((c) => c.role === role);
}

function revoke(r: ServerRoom): void {
  for (const t of Object.values(r.tokens)) if (t) tokens.delete(t);
  for (const c of conns.get(r.id) ?? []) {
    c.res.write(`data: ${JSON.stringify({ revoked: true })}\n\n`);
    c.res.end();
  }
  conns.delete(r.id);
  rooms.delete(r.id);
  save();
}

function validTone(t: unknown): TonePayload | undefined {
  if (!t || typeof t !== "object") return undefined;
  const o = t as Record<string, unknown>;
  if (!TONES.includes(o.label as Tone)) return undefined;
  if (!["low", "medium", "high"].includes(o.confidence as string)) return undefined;
  return { label: o.label as Tone, confidence: o.confidence as ConfidenceBand, modelVersion: String(o.modelVersion ?? ""), simulated: !!o.simulated };
}

// Fixed-window rate limit per IP.
const hits = new Map<string, { n: number; reset: number }>();
function limited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now > h.reset) {
    hits.set(key, { n: 1, reset: now + windowMs });
    return false;
  }
  return ++h.n > max;
}

function ip(req: IncomingMessage): string {
  return String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "").split(",")[0].trim();
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 8192) throw new Error("too_large");
    chunks.push(c as Buffer);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
}

function auth(req: IncomingMessage, url: URL) {
  const h = req.headers.authorization;
  const t = h?.startsWith("Bearer ") ? h.slice(7) : url.searchParams.get("token") ?? "";
  const entry = tokens.get(t);
  const room = entry && rooms.get(entry.roomId);
  return room ? { room, role: entry!.role } : undefined;
}

// ---------- API ----------
async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const path = url.pathname.slice(5);
  if (limited(`all:${ip(req)}`, 120, 10_000)) return send(res, 429, { error: "rate_limited" });
  if (path === "health") return send(res, 200, { ok: true, kind: "test-server", encrypted: false });

  if (path === "events" && req.method === "GET") {
    const a = auth(req, url);
    if (!a) return send(res, 401, { error: "unauthorized" });
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", "x-accel-buffering": "no" });
    const c: Conn = { res, role: a.role };
    if (!conns.has(a.room.id)) conns.set(a.room.id, new Set());
    conns.get(a.room.id)!.add(c);
    const ping = setInterval(() => res.write(": ping\n\n"), 25_000);
    req.on("close", () => {
      clearInterval(ping);
      conns.get(a.room.id)?.delete(c);
    });
    opMarkDelivered(a.room, a.role);
    broadcast(a.room);
    return;
  }

  if (req.method !== "POST") return send(res, 405, { error: "method" });
  let body: Record<string, unknown>;
  try {
    body = await readJson(req);
  } catch {
    return send(res, 400, { error: "bad_request" });
  }
  const now = Date.now();

  if (path === "invite") {
    if (limited(`invite:${ip(req)}`, 10, 60_000)) return send(res, 429, { error: "rate_limited" });
    const a = auth(req, url);
    if (a && !a.room.pair) {
      opCreateInvite(a.room, "A", now); // refresh the code in the same unpaired room
      broadcast(a.room);
      return send(res, 200, { token: a.room.tokens.A, role: "A" });
    }
    const r: ServerRoom = { ...emptyRoom(), id: token(), tokens: { A: token() }, lastActive: now };
    opCreateInvite(r, "A", now);
    rooms.set(r.id, r);
    tokens.set(r.tokens.A!, { roomId: r.id, role: "A" });
    save();
    return send(res, 200, { token: r.tokens.A, role: "A" });
  }

  if (path === "accept") {
    if (limited(`accept:${ip(req)}`, 10, 60_000)) return send(res, 429, { error: "rate_limited" });
    const code = String(body.code ?? "").trim().toUpperCase();
    const r = [...rooms.values()].find((x) => x.invite?.code === code);
    const mine = auth(req, url);
    if (!r) return send(res, 200, { ok: false, reason: "not_found" });
    if (mine && mine.room.id === r.id) return send(res, 200, { ok: false, reason: "self" });
    const result = opAccept(r, code, "B", now);
    if (!result.ok) return send(res, 200, result);
    const tb = token();
    r.tokens.B = tb;
    tokens.set(tb, { roomId: r.id, role: "B" });
    // The acceptor's own unused invite room, if any, is discarded.
    if (mine && !mine.room.pair) revoke(mine.room);
    broadcast(r);
    return send(res, 200, { ok: true, token: r.tokens.B, role: "B" });
  }

  const a = auth(req, url);
  if (!a) return send(res, 401, { error: "unauthorized" });
  const { room: r, role } = a;
  const id = String(body.id ?? "");
  let ok = true;
  switch (path) {
    case "send": {
      if (limited(`send:${r.tokens[role]}`, 30, 10_000)) return send(res, 429, { error: "rate_limited" });
      const m = opSend(r, role, { id, body: String(body.body ?? ""), timestamp: Number(body.timestamp) || now }, online(r, partnerOf(role)));
      ok = !!m;
      break;
    }
    case "tone": ok = opAttachTone(r, role, id, validTone(body.tone)); break;
    case "correct": {
      const t = body.tone === "retract" ? "retract" : TONES.includes(body.tone as Tone) ? (body.tone as Tone) : undefined;
      ok = !!t && opCorrectTone(r, role, id, t);
      break;
    }
    case "react": ok = opReact(r, role, id, String(body.emoji ?? "")); break;
    case "read": opMarkRead(r, role); break;
    case "sharing": opSetSharing(r, role, body.on === true); break;
    case "unpair":
      opUnpair(r);
      revoke(r);
      return send(res, 200, { ok: true });
    default:
      return send(res, 404, { error: "not_found" });
  }
  broadcast(r);
  return send(res, ok ? 200 : 400, { ok });
}

// ---------- static files ----------
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".png": "image/png", ".json": "application/json",
};
async function serveStatic(res: ServerResponse, url: URL): Promise<void> {
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
  if (!p) p = "index.html";
  let file = join(STATIC_DIR, p);
  if (!file.startsWith(STATIC_DIR)) return send(res, 403, { error: "forbidden" });
  if (!(await stat(file).catch(() => null))?.isFile()) file = join(STATIC_DIR, "index.html");
  try {
    const data = await readFile(file);
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": file.includes("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(data);
  } catch {
    send(res, 404, { error: "not_found" });
  }
}

export const server = createServer((req, res) => {
  res.setHeader("x-content-type-options", "nosniff");
  res.setHeader("referrer-policy", "no-referrer");
  res.setHeader("content-security-policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname.startsWith("/api/")) void api(req, res, url).catch(() => send(res, 500, { error: "server" }));
  else void serveStatic(res, url);
});

// Housekeeping: drop expired unpaired invites and long-idle rooms.
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (!r.pair && (!r.invite || isExpired(r.invite, now - 3600_000))) revoke(r);
    else if (now - r.lastActive > ROOM_IDLE_MS) revoke(r);
  }
  for (const [k, h] of hits) if (now > h.reset) hits.delete(k);
}, 10 * 60_000).unref();

server.listen(PORT, () => console.log(`TypePulse test server on :${PORT} (NOT encrypted, test use only)`));
