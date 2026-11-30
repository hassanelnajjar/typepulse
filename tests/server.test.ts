import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

let base = "";
let server: Server;

beforeAll(async () => {
  process.env.PORT = "0";
  process.env.STATIC_DIR = "/nonexistent";
  delete process.env.DATA_FILE;
  ({ server } = await import("../server/index"));
  if (!server.listening) await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => server.close());

async function post(path: string, body: unknown, token?: string) {
  const r = await fetch(`${base}/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return { status: r.status, json: await r.json() };
}

async function firstEvent(token: string) {
  const ctrl = new AbortController();
  const r = await fetch(`${base}/events?token=${token}`, { signal: ctrl.signal });
  const reader = r.body!.getReader();
  let text = "";
  while (!text.includes("\n\n")) text += new TextDecoder().decode((await reader.read()).value);
  ctrl.abort();
  return JSON.parse(text.slice(text.indexOf("data: ") + 6, text.indexOf("\n\n")));
}

describe("test server", () => {
  it("pairs two devices, relays messages and enforces membership", async () => {
    expect((await fetch(`${base}/health`).then((r) => r.json())).encrypted).toBe(false);

    const a = (await post("invite", {})).json;
    const viewA = await firstEvent(a.token);
    expect(viewA.me).toBe("A");
    const code = viewA.invite.code;

    expect((await post("accept", { code }, a.token)).json).toEqual({ ok: false, reason: "self" });
    expect((await post("accept", { code: "ZZZZZZ" })).json.reason).toBe("not_found");
    const b = (await post("accept", { code })).json;
    expect(b).toMatchObject({ ok: true, role: "B" });
    expect((await post("accept", { code })).json.reason).toBe("not_found"); // single use

    expect((await post("send", { id: "00000000000000a1", body: "hi", timestamp: 1 }, a.token)).json.ok).toBe(true);
    // Tone is dropped until both partners opt in.
    const tone = { label: "happiness", confidence: "high", modelVersion: "simulated-0.1", simulated: true };
    expect((await post("tone", { id: "00000000000000a1", tone }, a.token)).status).toBe(400);
    await post("sharing", { on: true }, a.token);
    await post("sharing", { on: true }, b.token);
    expect((await post("tone", { id: "00000000000000a1", tone }, a.token)).json.ok).toBe(true);
    expect((await post("tone", { id: "00000000000000a1", tone }, b.token)).status).toBe(400); // not the sender

    const viewB = await firstEvent(b.token);
    expect(viewB.me).toBe("B");
    expect(viewB.invite).toBeUndefined();
    expect(viewB.messages[0]).toMatchObject({ body: "hi", senderId: "A", tone: { label: "happiness" } });

    expect((await post("send", { id: "00000000000000b1", body: "x" }, "not-a-token")).status).toBe(401);

    await post("unpair", {}, b.token);
    expect((await post("read", {}, a.token)).status).toBe(401); // both tokens revoked
  });
});
