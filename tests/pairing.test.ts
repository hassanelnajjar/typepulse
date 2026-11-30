import { describe, expect, it } from "vitest";
import { acceptInvite, createInvite, INVITE_TTL_MS } from "../src/core/pairing";

describe("pairing", () => {
  const now = 1_000_000;
  it("pairs two different users with a valid code (case-insensitive)", () => {
    const inv = createInvite("A", now);
    const r = acceptInvite(inv, inv.code.toLowerCase(), "B", undefined, now + 1000);
    expect(r.ok && r.pair.members).toEqual(["A", "B"]);
  });
  it("rejects expired invites", () => {
    const inv = createInvite("A", now);
    expect(acceptInvite(inv, inv.code, "B", undefined, now + INVITE_TTL_MS)).toEqual({ ok: false, reason: "expired" });
  });
  it("rejects self-acceptance, wrong codes and a third pairing", () => {
    const inv = createInvite("A", now);
    expect(acceptInvite(inv, inv.code, "A", undefined, now)).toEqual({ ok: false, reason: "self" });
    expect(acceptInvite(inv, "ZZZZZZ", "B", undefined, now)).toEqual({ ok: false, reason: "not_found" });
    const pair = { id: "p", members: ["A", "B"] as ["A", "B"], createdAt: now };
    expect(acceptInvite(inv, inv.code, "B", pair, now)).toEqual({ ok: false, reason: "already_paired" });
  });
});
