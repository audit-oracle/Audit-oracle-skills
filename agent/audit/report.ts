/**
 * Assembles the final AuditReport JSON.
 *
 * `reportId` = sha256 over canonical report fields (deterministic per-audit
 * inputs only — chainId, contract, payment.txHash if any). Same inputs always
 * produce the same id, allowing on-chain dedup via AuditLog.reportIndex.
 */
import { createHash } from "node:crypto";
import type { AuditFinding, AuditReport } from "./pipeline.js";
import type { ContractSource } from "./source-loader.js";
import type { RiskScanResult } from "./risk-scan.js";
import type { LlmClaudeResult } from "./llm-claude.js";
import type { LlmOkxResult } from "./llm-okx.js";
import type { ArbiterResult } from "./llm-arbiter.js";
import { computeScore, computeVerdict } from "./verdict.js";

export interface AssembleInput {
  chainId: number;
  contract: string;
  source: ContractSource;
  scan: RiskScanResult;
  claude: LlmClaudeResult;
  okx: LlmOkxResult;
  arbiter: ArbiterResult;
  payment?: { txHash: string; payer: string; amount: string; depth: "quick" | "deep" };
}

export function makeReportId(input: AssembleInput): string {
  const seed = `${input.chainId}:${input.contract.toLowerCase()}:${input.payment?.txHash ?? "no-payment"}`;
  return createHash("sha256").update(seed).digest("hex");
}

export function assembleReport(input: AssembleInput): AuditReport {
  const findings: AuditFinding[] = input.arbiter.merged;
  const score = computeScore(findings);
  const verdict = computeVerdict(score, findings);
  const reportId = makeReportId(input);

  return {
    ok: true,
    reportId,
    chainId: input.chainId,
    contract: input.contract,
    verdict,
    score,
    findings,
    consensus: input.arbiter.consensus,
    okxScan: { dappScan: input.scan.dappScan, sigScan: input.scan.sigScans },
    llm: {
      claude: input.claude.stats,
      okx: input.okx.stats,
    },
    payment: input.payment
      ? {
          txHash: input.payment.txHash,
          payer: input.payment.payer,
          amount: input.payment.amount,
          asset: "USDC",
          depth: input.payment.depth,
        }
      : undefined,
    sourceMissing: input.source.sourceMissing,
    generatedAt: Date.now(),
  };
}
