/**
 * x402 server-side helpers: build the 402 PAYMENT-REQUIRED challenge body and
 * parse the inbound `X-PAYMENT` header.
 *
 * Wire format follows IntentHub's mock-server: the response body is the base64
 * encoding of the JSON payload (Content-Type: application/json), so existing
 * x402 client libraries can decode it identically.
 */
import { randomUUID } from "node:crypto";
import { getConfig } from "../config.js";

export type AuditDepth = "quick" | "deep";

export interface X402Challenge {
  x402Version: number;
  accepts: Array<{
    scheme: "exact";
    network: string;
    amount: string;
    asset: string;
    payTo: string;
    maxTimeoutSeconds: number;
    resource: string;
    description: string;
    extra: { nonce: string; chainId: number; depth: AuditDepth };
  }>;
}

export interface ParsedPayment {
  signature: string;
  authorization: {
    from: string;
    to: string;
    value: string;
    validAfter: string;
    validBefore: string;
    nonce: string;
  };
}

export function feeForDepth(depth: AuditDepth): bigint {
  const cfg = getConfig();
  return depth === "deep" ? cfg.AUDIT_FEE_DEEP : cfg.AUDIT_FEE_QUICK;
}

export function buildChallenge(depth: AuditDepth, nonce?: string): {
  body: string;
  payload: X402Challenge;
  nonce: string;
} {
  const cfg = getConfig();
  const n = nonce ?? randomUUID();
  const amount = feeForDepth(depth).toString();
  const payload: X402Challenge = {
    x402Version: 1,
    accepts: [
      {
        scheme: "exact",
        network: `eip155:${cfg.XLAYER_CHAIN_ID}`,
        amount,
        asset: cfg.USDC_XLAYER_ADDRESS,
        payTo: cfg.AUDIT_FEE_RECEIVER || "0x0000000000000000000000000000000000000000",
        maxTimeoutSeconds: 300,
        resource: "/audit",
        description: `AI smart-contract audit (${depth} depth)`,
        extra: { nonce: n, chainId: cfg.XLAYER_CHAIN_ID, depth },
      },
    ],
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64");
  return { body, payload, nonce: n };
}

export function parsePaymentHeader(header: string | null | undefined): ParsedPayment | null {
  if (!header) return null;
  try {
    const decoded = Buffer.from(header, "base64").toString("utf8");
    const parsed = JSON.parse(decoded) as Partial<ParsedPayment>;
    if (
      typeof parsed.signature !== "string" ||
      !parsed.authorization ||
      typeof parsed.authorization.from !== "string" ||
      typeof parsed.authorization.to !== "string" ||
      typeof parsed.authorization.value !== "string" ||
      typeof parsed.authorization.nonce !== "string"
    ) {
      return null;
    }
    return parsed as ParsedPayment;
  } catch {
    return null;
  }
}
