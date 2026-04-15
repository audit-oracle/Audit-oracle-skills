import { describe, it, expect, beforeEach } from "vitest";
import * as ns from "./nonce-store.js";

describe("nonce-store", () => {
  beforeEach(() => {
    ns._resetForTests();
  });

  it("reserves a fresh nonce as pending", () => {
    const r = ns.reserve("nonce-A", "quick");
    expect(r.status).toBe("pending");
    expect(r.depth).toBe("quick");
    expect(ns.size()).toBe(1);
  });

  it("isSettled is false until settle()", () => {
    ns.reserve("nonce-B", "deep");
    expect(ns.isSettled("nonce-B")).toBe(false);
    ns.claim("nonce-B", "0xpayer", "100000");
    expect(ns.isSettled("nonce-B")).toBe(false);
    ns.settle("nonce-B", "0xtx", "rid-xyz");
    expect(ns.isSettled("nonce-B")).toBe(true);
  });

  it("rejects claim of an already-settled nonce", () => {
    ns.reserve("nonce-C", "quick");
    ns.claim("nonce-C", "0xpayer", "100000");
    ns.settle("nonce-C", "0xtx", "rid");
    const ok = ns.claim("nonce-C", "0xpayer", "100000");
    expect(ok).toBe(false);
  });

  it("release() of unknown nonce is a no-op", () => {
    ns.release("ghost", "test");
    expect(ns.size()).toBe(0);
  });

  it("get() after settle returns the cached reportId", () => {
    ns.reserve("nonce-D", "deep");
    ns.claim("nonce-D", "0xp", "500000");
    ns.settle("nonce-D", "0xtx", "rid-D");
    const r = ns.get("nonce-D");
    expect(r?.status).toBe("settled");
    expect(r?.reportId).toBe("rid-D");
    expect(r?.paymentTxHash).toBe("0xtx");
  });
});
