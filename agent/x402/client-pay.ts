/**
 * Caller-side x402 helper. Used by the `audit-oracle-action` skill and the
 * `scripts/demo-audit.ts` demo script.
 *
 *   1. POST /audit          → expect HTTP 402 + base64 challenge
 *   2. okx-x402-payment     → TEE-sign the EIP-3009 transferWithAuthorization
 *   3. POST /audit again    → with `X-Payment` header, expect AuditReport
 *
 * On the server side the same nonce idempotency returns the cached report if
 * we retry, so this helper is safe to re-run.
 */
import { runOkx, mustOk } from "../lib/okx-cli.js";
import { getLogger } from "../lib/logger.js";

const log = getLogger("client-pay");

interface ChallengeAccept {
  scheme: string;
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  maxTimeoutSeconds: number;
  resource: string;
  description: string;
  extra?: { nonce?: string; chainId?: number; depth?: "quick" | "deep" };
}

interface ChallengePayload {
  x402Version: number;
  accepts: ChallengeAccept[];
}

interface PayResult {
  signature: string;
  authorization: Record<string, unknown>;
}

export interface AuditCallerInput {
  baseUrl: string;
  chainId: number;
  contractAddress: string;
  depth?: "quick" | "deep";
  includePdf?: boolean;
}

export interface AuditCallerResult {
  ok: true;
  report: unknown;
  paymentTxHash?: string;
  reportId?: string;
}

export async function payAndAudit(input: AuditCallerInput): Promise<AuditCallerResult> {
  const url = new URL("/audit", input.baseUrl).toString();
  const body = JSON.stringify({
    chainId: input.chainId,
    contractAddress: input.contractAddress,
    options: { depth: input.depth ?? "quick", includePdf: input.includePdf ?? false },
  });

  log.info({ url, depth: input.depth ?? "quick" }, "step 1: POST /audit (expect 402)");
  const first = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
  });
  if (first.status !== 402) {
    const txt = await first.text();
    throw new Error(`expected 402 from ${url}, got ${first.status}: ${txt.slice(0, 200)}`);
  }
  const b64 = (await first.text()).trim();
  let payload: ChallengePayload;
  try {
    payload = JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch (e) {
    throw new Error(`could not decode 402 body: ${(e as Error).message}`);
  }
  const accept = payload.accepts?.[0];
  if (!accept) throw new Error("402 payload missing accepts[0]");

  log.info(
    {
      asset: accept.asset,
      amount: accept.amount,
      payTo: accept.payTo,
      depth: accept.extra?.depth,
    },
    "step 2: TEE-sign x402 payment via okx-x402-payment",
  );
  const payResp = await runOkx<PayResult>(
    "payment",
    "x402-pay",
    [
      "--network", accept.network,
      "--amount", accept.amount,
      "--pay-to", accept.payTo,
      "--asset", accept.asset,
      "--max-timeout-seconds", (accept.maxTimeoutSeconds ?? 300).toString(),
    ],
    { reason: "audit-oracle x402-pay", timeoutMs: 30_000 },
  );
  const pay = mustOk(payResp, "x402-pay");

  const headerValue = Buffer.from(
    JSON.stringify({ signature: pay.signature, authorization: pay.authorization }),
  ).toString("base64");

  log.info("step 3: POST /audit with X-Payment (expect 200 + AuditReport)");
  const second = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Payment": headerValue,
    },
    body,
  });
  const text = await second.text();
  if (!second.ok) {
    throw new Error(`audit failed (HTTP ${second.status}): ${text.slice(0, 400)}`);
  }
  let report: { reportId?: string; payment?: { txHash?: string } };
  try {
    report = JSON.parse(text);
  } catch {
    throw new Error(`non-JSON audit response: ${text.slice(0, 200)}`);
  }
  return {
    ok: true,
    report,
    reportId: report.reportId,
    paymentTxHash: report.payment?.txHash,
  };
}
