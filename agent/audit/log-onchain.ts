/**
 * AuditLog.logAudit on-chain emitter.
 *
 * Encodes the call, sends it via okx-agentic-wallet (`wallet contract-call
 * --force`), waits for receipt, returns tx hash + block number.
 *
 * Guarded by an in-process mutex: AuditLog is `onlyAdmin`, so two concurrent
 * audits broadcasting from the same TEE wallet would race the nonce. The
 * mutex serializes broadcasts.
 */
import { encodeFunctionData, parseAbi, type Address, getAddress } from "viem";
import { getConfig } from "../config.js";
import { getPublicClient, explorerTxUrl } from "../lib/viem-clients.js";
import { runOkx } from "../lib/okx-cli.js";
import { getLogger } from "../lib/logger.js";
import { verdictCode } from "./verdict.js";
import type { AuditReport } from "./pipeline.js";

const log = getLogger("log-onchain");

const AUDIT_LOG_ABI = parseAbi([
  "function logAudit(bytes32 reportId, address contractAudited, uint8 verdict, uint8 score, address payer, string ipfsCid) returns (uint256)",
  "event AuditLogged(uint256 indexed id, bytes32 indexed reportId, address indexed contractAudited, uint8 verdict, uint8 score, address payer)",
]);

let mutex: Promise<void> = Promise.resolve();
function withMutex<T>(fn: () => Promise<T>): Promise<T> {
  const result = mutex.then(fn, fn);
  // Replace mutex with a promise that resolves after fn completes (success or fail), but doesn't reject the chain.
  mutex = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

export interface OnChainLogResult {
  ok: true;
  auditLogTxHash: string;
  blockNumber: number;
  xLayerExplorerUrl: string;
}

export interface OnChainLogError {
  ok: false;
  error: string;
}

export async function logAuditOnChain(
  report: AuditReport,
  ipfsCid = "",
): Promise<OnChainLogResult | OnChainLogError> {
  const cfg = getConfig();
  if (!cfg.AUDIT_LOG_ADDRESS) {
    return { ok: false, error: "AUDIT_LOG_ADDRESS not configured" };
  }
  if (!report.payment?.payer) {
    return { ok: false, error: "report has no payment.payer (cannot log on-chain)" };
  }

  return withMutex(async () => {
    const auditLog = getAddress(cfg.AUDIT_LOG_ADDRESS) as Address;
    const reportIdBytes = (`0x${report.reportId}`) as `0x${string}`;
    const payer = getAddress(report.payment!.payer) as Address;
    const contractAudited = getAddress(report.contract) as Address;
    const data = encodeFunctionData({
      abi: AUDIT_LOG_ABI,
      functionName: "logAudit",
      args: [
        reportIdBytes,
        contractAudited,
        verdictCode(report.verdict),
        report.score,
        payer,
        ipfsCid,
      ],
    });

    log.info({ reportId: report.reportId, verdict: report.verdict, score: report.score }, "broadcasting AuditLog.logAudit");

    const resp = await runOkx<{ txHash?: string; transactionHash?: string; hash?: string }>(
      "wallet",
      "contract-call",
      [
        "--chain", cfg.XLAYER_CHAIN_ID.toString(),
        "--to", auditLog,
        "--input-data", data,
        "--amt", "0",
        "--force",
      ],
      { reason: "AuditLog.logAudit", timeoutMs: 60_000 },
    );
    if (!resp.ok) {
      return { ok: false, error: `wallet contract-call failed: ${"message" in resp ? resp.message : "unknown"}` } as OnChainLogError;
    }
    const txHash = ((resp.data as { txHash?: string; transactionHash?: string; hash?: string }).txHash ??
      (resp.data as { transactionHash?: string }).transactionHash ??
      (resp.data as { hash?: string }).hash) as `0x${string}` | undefined;
    if (!txHash) return { ok: false, error: "no txHash in CLI response" };

    const pub = getPublicClient();
    const receipt = await pub.waitForTransactionReceipt({ hash: txHash, timeout: 60_000 });
    if (receipt.status !== "success") {
      return { ok: false, error: `AuditLog tx reverted: ${txHash}` };
    }

    return {
      ok: true,
      auditLogTxHash: txHash,
      blockNumber: Number(receipt.blockNumber),
      xLayerExplorerUrl: explorerTxUrl(txHash),
    };
  });
}
