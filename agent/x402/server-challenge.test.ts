import { describe, it, expect, beforeEach } from "vitest";
import { buildChallenge, parsePaymentHeader, feeForDepth } from "./server-challenge.js";
import { resetConfig } from "../config.js";

describe("server-challenge", () => {
  beforeEach(() => {
    process.env.AUDIT_FEE_RECEIVER = "0x1111111111111111111111111111111111111111";
    process.env.USDC_XLAYER_ADDRESS = "0x74b7f16337b8972027f6196a17a631ac6de26d22";
    process.env.AUDIT_FEE_QUICK = "100000";
    process.env.AUDIT_FEE_DEEP = "500000";
    resetConfig();
  });

  it("builds a quick-depth challenge and base64 round-trips", () => {
    const { body, payload, nonce } = buildChallenge("quick");
    expect(payload.x402Version).toBe(1);
    expect(payload.accepts[0].amount).toBe("100000");
    expect(payload.accepts[0].extra.depth).toBe("quick");
    expect(payload.accepts[0].extra.nonce).toBe(nonce);
    expect(payload.accepts[0].network).toBe("eip155:196");
    const decoded = JSON.parse(Buffer.from(body, "base64").toString("utf8"));
    expect(decoded.accepts[0].asset).toBe("0x74b7f16337b8972027f6196a17a631ac6de26d22");
  });

  it("buildChallenge with depth=deep yields the deep fee", () => {
    const { payload } = buildChallenge("deep");
    expect(payload.accepts[0].amount).toBe("500000");
    expect(payload.accepts[0].extra.depth).toBe("deep");
  });

  it("feeForDepth returns the configured bigints", () => {
    expect(feeForDepth("quick")).toBe(100000n);
    expect(feeForDepth("deep")).toBe(500000n);
  });

  it("parsePaymentHeader rejects null/empty/non-base64", () => {
    expect(parsePaymentHeader(null)).toBeNull();
    expect(parsePaymentHeader("")).toBeNull();
    expect(parsePaymentHeader("not-base64-!!!")).toBeNull();
  });

  it("parsePaymentHeader parses a valid payload", () => {
    const auth = {
      from: "0xaaaa",
      to: "0xbbbb",
      value: "100000",
      validAfter: "0",
      validBefore: "9999999999",
      nonce: "0xnonce",
    };
    const header = Buffer.from(JSON.stringify({ signature: "0xdead", authorization: auth })).toString("base64");
    const parsed = parsePaymentHeader(header);
    expect(parsed?.signature).toBe("0xdead");
    expect(parsed?.authorization.from).toBe("0xaaaa");
  });

  it("parsePaymentHeader rejects payload missing required fields", () => {
    const header = Buffer.from(JSON.stringify({ signature: "0xdead" })).toString("base64");
    expect(parsePaymentHeader(header)).toBeNull();
  });
});
