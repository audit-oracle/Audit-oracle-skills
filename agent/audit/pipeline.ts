/**
 * Audit pipeline orchestrator. 6 steps, SSE-emitting:
 *   1. load-source       → source-loader
 *   2. risk-scan         → okx-security
 *   3. dual-llm-analyze  → claude + okx-llm in parallel
 *   4. arbiter-merge     → llm-arbiter
 *   5. assemble-report   → verdict + report (sha256 reportId)
 *   6. log-onchain       → AuditLog.logAudit
 */
import { emitEvent } from "../api/events.js";
import { getLogger } from "../lib/logger.js";
import { loadContract, type ContractSource } from "./source-loader.js";
import { scanContract, type RiskScanResult } from "./risk-scan.js";
import { analyzeWithClaude } from "./llm-claude.js";
import { analyzeWithOkx } from "./llm-okx.js";
import { merge as arbiterMerge } from "./llm-arbiter.js";
import { assembleReport } from "./report.js";
import { logAuditOnChain } from "./log-onchain.js";
import type { UserTemplateInput } from "./prompts.js";

const log = getLogger("pipeline");

export interface AuditFinding {
  id: string;
  severity: "CRITICAL" | "HIGH" | "MED" | "LOW" | "INFO";
  source: "okx-security" | "claude-llm" | "okx-llm" | "both";
  title: string;
  description: string;
  location?: { file: string; lines: [number, number] };
  swcId?: string;
}

export interface AuditReport {
  ok: true;
  reportId: string;
  chainId: number;
  contract: string;
  verdict: "PASS" | "WARN" | "BLOCK";
  score: number;
  findings: AuditFinding[];
  consensus: { agreement: number | null; disagreements: unknown[] };
  okxScan?: { dappScan?: unknown; sigScan?: unknown };
  llm?: {
    claude?: { model: string; inputTokens: number; outputTokens: number; cacheRead: number; cacheCreate: number };
    okx?: { model: string; inputTokens?: number; outputTokens?: number };
  };
  onchain?: { auditLogTxHash: string; blockNumber: number; xLayerExplorerUrl: string };
  pdfUrl?: string;
  payment?: { txHash: string; payer: string; amount: string; asset: "USDC"; depth: "quick" | "deep" };
  sourceMissing?: boolean;
  generatedAt: number;
}

export interface RunAuditInput {
  chainId: number;
  contractAddress: string;
  depth: "quick" | "deep";
  payment?: { txHash: string; payer: string; amount: string };
}

const LLM_TIMEOUT_MS = 90_000;

function timeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

function summarizeScanForLlm(scan: RiskScanResult): string {
  const lines: string[] = [];
  if (scan.dappScan) {
    const tags = Array.isArray(scan.dappScan.tags) ? scan.dappScan.tags.join(", ") : "(none)";
    lines.push(`dapp-scan: action=${scan.dappScan.action ?? scan.dappScan.level ?? "?"} tags=${tags}`);
  } else {
    lines.push("dapp-scan: unavailable");
  }
  for (const s of scan.sigScans) {
    if (!s.resp) continue;
    const action = s.resp.action ?? s.resp.level ?? "";
    if (action && (action.toLowerCase().includes("warn") || action.toLowerCase().includes("block"))) {
      lines.push(`sig-scan ${s.selector}: ${action}`);
    }
  }
  return lines.join("\n");
}

function emitFindings(reportId: string, findings: AuditFinding[]) {
  for (const f of findings) {
    emitEvent({
      type: "finding",
      reportId,
      severity: f.severity,
      title: f.title,
      source: f.source,
      t: Date.now(),
    });
  }
}

export async function runAudit(input: RunAuditInput): Promise<AuditReport> {
  const { chainId, contractAddress, depth, payment } = input;

  // -------- step 1: load-source --------
  emitEvent({ type: "step", step: "load-source", status: "start", t: Date.now(), meta: { contract: contractAddress } });
  let source: ContractSource;
  try {
    source = await loadContract(chainId, contractAddress);
    emitEvent({
      type: "step", step: "load-source", status: "ok", t: Date.now(),
      meta: { origin: source.origin, sourceMissing: source.sourceMissing, lines: source.lineCount },
    });
  } catch (e) {
    emitEvent({ type: "step", step: "load-source", status: "error", t: Date.now(), meta: { err: (e as Error).message } });
    throw e;
  }

  // -------- step 2: risk-scan --------
  emitEvent({ type: "step", step: "risk-scan", status: "start", t: Date.now() });
  let scan: RiskScanResult;
  try {
    scan = await scanContract(chainId, contractAddress, source.source);
    emitEvent({ type: "step", step: "risk-scan", status: "ok", t: Date.now(), meta: { findings: scan.findings.length } });
  } catch (e) {
    log.warn({ err: (e as Error).message }, "risk-scan threw — degraded");
    scan = { findings: [], sigScans: [] };
    emitEvent({ type: "step", step: "risk-scan", status: "error", t: Date.now(), meta: { err: (e as Error).message } });
  }

  // -------- step 3: dual LLM (parallel, depth-gated) --------
  const tmpl: UserTemplateInput = {
    contract: contractAddress,
    chainId,
    contractName: source.contractName,
    compilerVersion: source.compilerVersion,
    origin: source.origin,
    sourceMissing: source.sourceMissing,
    source: source.source,
    okxScanContext: summarizeScanForLlm(scan),
  };

  emitEvent({ type: "step", step: "dual-llm-analyze", status: "start", t: Date.now(), meta: { depth } });

  // Depth gating: "quick" runs Claude only; "deep" runs both engines.
  const claudePromise = source.sourceMissing
    ? Promise.resolve({ findings: [], summary: "(source not verified)", stats: { model: "skipped", inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheCreate: 0 } })
    : timeout(analyzeWithClaude(tmpl, source.files), LLM_TIMEOUT_MS, "claude").catch((e) => {
        log.warn({ err: (e as Error).message }, "claude failed — degraded");
        return { findings: [], summary: `(claude error: ${(e as Error).message})`, stats: { model: "error", inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheCreate: 0 } };
      });

  const okxPromise = depth === "deep" && !source.sourceMissing
    ? timeout(analyzeWithOkx(tmpl, source.files), LLM_TIMEOUT_MS, "okx-llm").catch((e) => {
        log.warn({ err: (e as Error).message }, "okx-llm failed — degraded");
        return { findings: [], summary: `(okx error: ${(e as Error).message})`, stats: { model: "error" } };
      })
    : Promise.resolve({ findings: [], summary: "(okx-llm not invoked at quick depth)", stats: { model: "skipped" } });

  const [claude, okx] = await Promise.all([claudePromise, okxPromise]);
  emitEvent({
    type: "step", step: "dual-llm-analyze", status: "ok", t: Date.now(),
    meta: { claudeFindings: claude.findings.length, okxFindings: okx.findings.length },
  });

  // -------- step 4: arbiter --------
  emitEvent({ type: "step", step: "arbiter-merge", status: "start", t: Date.now() });
  const arbiter = arbiterMerge(claude.findings, okx.findings, scan.findings);
  emitEvent({
    type: "step", step: "arbiter-merge", status: "ok", t: Date.now(),
    meta: { merged: arbiter.merged.length, agreement: arbiter.consensus.agreement, disagreements: arbiter.consensus.disagreements.length },
  });

  // -------- step 5: assemble report --------
  emitEvent({ type: "step", step: "assemble-report", status: "start", t: Date.now() });
  const report = assembleReport({
    chainId,
    contract: contractAddress,
    source,
    scan,
    claude,
    okx,
    arbiter,
    payment: payment ? { ...payment, depth } : undefined,
  });
  emitFindings(report.reportId, report.findings);
  emitEvent({ type: "verdict", reportId: report.reportId, verdict: report.verdict, score: report.score, t: Date.now() });

  // -------- step 6: log on-chain --------
  if (payment) {
    emitEvent({ type: "step", step: "log-onchain", status: "start", t: Date.now() });
    const onChain = await logAuditOnChain(report);
    if (onChain.ok) {
      report.onchain = {
        auditLogTxHash: onChain.auditLogTxHash,
        blockNumber: onChain.blockNumber,
        xLayerExplorerUrl: onChain.xLayerExplorerUrl,
      };
      emitEvent({ type: "onchain-logged", reportId: report.reportId, auditLogTxHash: onChain.auditLogTxHash, t: Date.now() });
      emitEvent({ type: "step", step: "log-onchain", status: "ok", t: Date.now(), meta: { txHash: onChain.auditLogTxHash } });
    } else {
      log.warn({ err: onChain.error, reportId: report.reportId }, "on-chain log failed");
      emitEvent({ type: "step", step: "log-onchain", status: "error", t: Date.now(), meta: { err: onChain.error } });
    }
  } else {
    log.info("no payment — skipping on-chain log (MCP path)");
  }

  return report;
}
