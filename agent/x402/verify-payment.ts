/**
 * x402 payment verification: takes a parsed `X-PAYMENT` header (signature +
 * EIP-3009 transferWithAuthorization payload) and settles it on-chain via the
 * agent's TEE wallet. Confirms a `Transfer(payer → receiver, value ≥ amount)`
 * event in the receipt before returning success.
 *
 * Uses the okx-agentic-wallet skill (`onchainos wallet contract-call --force`)
 * to broadcast, so the agent's private key never leaves the enclave.
 */
import { encodeFunctionData, parseAbi, type Address, getAddress, parseEventLogs } from "viem";
import { getConfig } from "../config.js";
import { getPublicClient, explorerTxUrl } from "../lib/viem-clients.js";
import { runOkx } from "../lib/okx-cli.js";
import { getLogger } from "../lib/logger.js";
import type { ParsedPayment } from "./server-challenge.js";

const log = getLogger("verify-payment");

const USDC_ABI = parseAbi([
  "function transferWithAuthorization(address from, address to, uint256 value, uint256 validAfter, uint256 validBefore, bytes32 nonce, uint8 v, bytes32 r, bytes32 s)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
]);

export interface PaymentResult {
  ok: true;
  txHash: string;
  blockNumber: bigint;
  payer: string;
  amount: string;
  explorerUrl: string;
}

export interface PaymentError {
  ok: false;
  error: string;
  detail?: unknown;
}

function splitSignature(sig: string): { v: number; r: `0x${string}`; s: `0x${string}` } {
  const clean = sig.startsWith("0x") ? sig.slice(2) : sig;
  if (clean.length !== 130) throw new Error(`bad signature length ${clean.length}`);
  const r = `0x${clean.slice(0, 64)}` as `0x${string}`;
  const s = `0x${clean.slice(64, 128)}` as `0x${string}`;
  let v = parseInt(clean.slice(128, 130), 16);
  if (v < 27) v += 27;
  return { v, r, s };
}

export async function verifyAndSettle(
  pay: ParsedPayment,
  expectedAmount: bigint,
  expectedReceiver: Address,
): Promise<PaymentResult | PaymentError> {
  const cfg = getConfig();
  const usdc = getAddress(cfg.USDC_XLAYER_ADDRESS) as Address;

  // Defensive checks
  let receiver: Address;
  let payer: Address;
  let value: bigint;
  let nonceBytes: `0x${string}`;
  try {
    receiver = getAddress(pay.authorization.to) as Address;
    payer = getAddress(pay.authorization.from) as Address;
    value = BigInt(pay.authorization.value);
    nonceBytes = pay.authorization.nonce as `0x${string}`;
  } catch (e) {
    return { ok: false, error: `bad authorization payload: ${(e as Error).message}` };
  }

  if (receiver.toLowerCase() !== expectedReceiver.toLowerCase()) {
    return {
      ok: false,
      error: `wrong recipient: got ${receiver}, expected ${expectedReceiver}`,
    };
  }
  if (value < expectedAmount) {
    return {
      ok: false,
      error: `insufficient amount: got ${value.toString()}, expected ≥ ${expectedAmount.toString()}`,
    };
  }
  const now = Math.floor(Date.now() / 1000);
  const validAfter = Number(pay.authorization.validAfter);
  const validBefore = Number(pay.authorization.validBefore);
  if (Number.isFinite(validAfter) && now < validAfter) {
    return { ok: false, error: `authorization not yet valid (validAfter=${validAfter})` };
  }
  if (Number.isFinite(validBefore) && now >= validBefore) {
    return { ok: false, error: `authorization expired (validBefore=${validBefore})` };
  }

  const sig = splitSignature(pay.signature);

  const calldata = encodeFunctionData({
    abi: USDC_ABI,
    functionName: "transferWithAuthorization",
    args: [
      payer,
      receiver,
      value,
      BigInt(validAfter || 0),
      BigInt(validBefore || 0),
      nonceBytes,
      sig.v,
      sig.r,
      sig.s,
    ],
  });

  log.info({ payer, receiver, value: value.toString(), nonce: nonceBytes }, "settling x402 payment");

  const callResp = await runOkx<{ txHash?: string; transactionHash?: string }>(
    "wallet",
    "contract-call",
    [
      "--chain", cfg.XLAYER_CHAIN_ID.toString(),
      "--to", usdc,
      "--input-data", calldata,
      "--amt", "0",
      "--force",
    ],
    { reason: "x402 transferWithAuthorization", timeoutMs: 60_000 },
  );

  if (!callResp.ok) {
    const detail = "message" in callResp ? callResp.message : "unknown";
    return { ok: false, error: `wallet contract-call failed: ${detail}`, detail: callResp };
  }

  const data = callResp.data as { txHash?: string; transactionHash?: string; hash?: string };
  const txHash = (data.txHash ?? data.transactionHash ?? data.hash) as `0x${string}` | undefined;
  if (!txHash) {
    return { ok: false, error: "no txHash in CLI response", detail: callResp.data };
  }

  // Wait for receipt and confirm Transfer event
  const pub = getPublicClient();
  const receipt = await pub.waitForTransactionReceipt({ hash: txHash, timeout: 60_000 });
  if (receipt.status !== "success") {
    return { ok: false, error: `tx reverted: ${txHash}` };
  }

  const events = parseEventLogs({
    abi: USDC_ABI,
    logs: receipt.logs,
    eventName: "Transfer",
  });
  const transfer = events.find(
    (ev) =>
      ev.address.toLowerCase() === usdc.toLowerCase() &&
      ev.args.from?.toLowerCase() === payer.toLowerCase() &&
      ev.args.to?.toLowerCase() === receiver.toLowerCase() &&
      ev.args.value !== undefined &&
      ev.args.value >= expectedAmount,
  );
  if (!transfer) {
    return { ok: false, error: `no matching Transfer event in receipt ${txHash}` };
  }

  return {
    ok: true,
    txHash,
    blockNumber: receipt.blockNumber,
    payer,
    amount: value.toString(),
    explorerUrl: explorerTxUrl(txHash),
  };
}
