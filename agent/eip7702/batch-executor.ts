/**
 * EIP-7702 batch executor for Audit-Oracle.
 *
 * Standard demo flow: caller EOA authorizes BatchCallDelegate via type-0x04 tx
 * and bundles N calls into one. For Audit-Oracle the headline scenario is
 *   {USDC.approve(receiver, fee), AuditOracle.payAuditFee(...), downstream-call}
 * -- atomically and without separate gas costs per leg.
 *
 * Falls back to a plain Multicall to BatchCallDelegate.executeBatch when the
 * RPC rejects type-0x04 (e.g., EIP-7702 not yet active on the chain).
 */
import {
  createWalletClient,
  createPublicClient,
  http,
  encodeFunctionData,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { getConfig } from "../config.js";
import { xLayer } from "../lib/viem-clients.js";
import { batchCallDelegateAbi, type BatchCall } from "./delegate-abi.js";
import { getLogger } from "../lib/logger.js";

const log = getLogger("eip7702");

export type ExecuteMode = "EIP7702" | "MULTICALL_FALLBACK";

export interface ExecuteResult {
  ok: true;
  hash: Hex;
  mode: ExecuteMode;
  gasUsed: bigint;
  perCallGasEstimate: bigint;
  savingsPct: number;
}

export interface ExecuteError {
  ok: false;
  error: string;
}

const NORMAL_TX_GAS_FLOOR = 21_000n;

export async function executeBatch(calls: BatchCall[]): Promise<ExecuteResult | ExecuteError> {
  const cfg = getConfig();
  if (!cfg.DEMO_EOA_PRIVATE_KEY) return { ok: false, error: "DEMO_EOA_PRIVATE_KEY missing" };
  if (!cfg.BATCH_CALL_DELEGATE_ADDRESS)
    return { ok: false, error: "BATCH_CALL_DELEGATE_ADDRESS missing" };

  const account = privateKeyToAccount(cfg.DEMO_EOA_PRIVATE_KEY as Hex);
  const transport = http(cfg.XLAYER_RPC_URL);
  const wallet = createWalletClient({ account, chain: xLayer, transport });
  const pub = createPublicClient({ chain: xLayer, transport });

  const totalValue = calls.reduce((s, c) => s + c.value, 0n);
  const callData = encodeFunctionData({
    abi: batchCallDelegateAbi,
    functionName: "executeBatch",
    args: [calls],
  });

  // Try EIP-7702 first
  try {
    log.info({ count: calls.length, delegate: cfg.BATCH_CALL_DELEGATE_ADDRESS }, "trying EIP-7702 path");
    const auth = await wallet.signAuthorization({
      contractAddress: cfg.BATCH_CALL_DELEGATE_ADDRESS as Hex,
      executor: "self",
    } as never);

    const hash = (await wallet.sendTransaction({
      to: account.address,
      data: callData,
      value: totalValue,
      authorizationList: [auth],
    } as never)) as Hex;

    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 60_000 });
    if (receipt.status !== "success") return { ok: false, error: `7702 tx reverted: ${hash}` };
    return mkResult(hash, "EIP7702", receipt.gasUsed, calls.length);
  } catch (e) {
    log.warn({ err: (e as Error).message }, "EIP-7702 path failed — falling back to Multicall");
  }

  // Fallback: plain call to BatchCallDelegate.executeBatch
  try {
    const hash = (await wallet.sendTransaction({
      to: cfg.BATCH_CALL_DELEGATE_ADDRESS as Hex,
      data: callData,
      value: totalValue,
    })) as Hex;
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 60_000 });
    if (receipt.status !== "success") return { ok: false, error: `multicall tx reverted: ${hash}` };
    return mkResult(hash, "MULTICALL_FALLBACK", receipt.gasUsed, calls.length);
  } catch (e) {
    return { ok: false, error: `multicall fallback failed: ${(e as Error).message}` };
  }
}

function mkResult(hash: Hex, mode: ExecuteMode, gasUsed: bigint, count: number): ExecuteResult {
  // Rough baseline: each independent tx pays ≥ 21k base + ~50k per ERC20 op.
  const perCallGasEstimate = NORMAL_TX_GAS_FLOOR + 50_000n;
  const baselineTotal = perCallGasEstimate * BigInt(count);
  const saved = baselineTotal > gasUsed ? Number(baselineTotal - gasUsed) : 0;
  const savingsPct = baselineTotal > 0n ? (saved / Number(baselineTotal)) * 100 : 0;
  return {
    ok: true,
    hash,
    mode,
    gasUsed,
    perCallGasEstimate,
    savingsPct,
  };
}
