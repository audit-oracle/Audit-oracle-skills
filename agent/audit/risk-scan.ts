/**
 * okx-security risk scanning, adapted for contract-level audit.
 *
 *   1. dapp-scan          — does the contract address itself appear in any
 *                            blacklist / known-malicious database?
 *   2. sig-scan (parallel) — for each public function selector extracted from
 *                            the source, is it a known phishing / drainer sig?
 *
 * Returns a structured ScanResult that the arbiter merges with LLM findings.
 *
 * Fail-safe: scanner timeouts produce a `scan_unavailable` finding rather
 * than aborting — the LLM side may still catch the issue.
 */
import { runOkx } from "../lib/okx-cli.js";
import { getLogger } from "../lib/logger.js";
import type { AuditFinding } from "./pipeline.js";

const log = getLogger("risk-scan");

const SCAN_TIMEOUT_MS = 8_000;

interface ScanResponse {
  action?: string;
  level?: string;
  risks?: Array<{ level?: string; title?: string; description?: string }>;
  items?: Array<{ level?: string; title?: string; description?: string }>;
  riskItemDetail?: Array<{ level?: string; title?: string; description?: string }>;
  warnings?: unknown;
  tags?: string[];
  verdict?: string;
}

export interface RiskScanResult {
  findings: AuditFinding[];
  dappScan?: ScanResponse;
  sigScans: Array<{ selector: string; resp?: ScanResponse }>;
}

function readLevel(r: ScanResponse | undefined): "block" | "warn" | "safe" | "unknown" {
  if (!r) return "unknown";
  const raw = (r.action ?? r.level ?? r.verdict ?? "").toString().toLowerCase();
  if (raw.includes("block") || raw.includes("dang") || raw.includes("deny")) return "block";
  if (raw.includes("warn") || raw.includes("caution") || raw.includes("risk")) return "warn";
  if (raw.includes("safe") || raw.includes("allow") || raw.includes("pass")) return "safe";
  const risks = (r.risks ?? r.items ?? r.riskItemDetail ?? []) as unknown[];
  const warnings = Array.isArray(r.warnings) ? r.warnings : r.warnings ? [r.warnings] : [];
  if (raw === "" && risks.length === 0 && warnings.length === 0) return "safe";
  return "unknown";
}

function levelToSeverity(level: "block" | "warn" | "safe" | "unknown"): AuditFinding["severity"] {
  switch (level) {
    case "block":
      return "CRITICAL";
    case "warn":
      return "MED";
    case "safe":
      return "INFO";
    default:
      return "LOW";
  }
}

/** Extract 4-byte selectors from a flattened Solidity source. Best-effort. */
export function extractSelectors(source: string): string[] {
  if (!source || source.length === 0) return [];
  // Strip comments
  const stripped = source
    .replace(/\/\/.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const re =
    /function\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*\(([^)]*)\)\s*(external|public)\b/g;
  const out = new Set<string>();
  let m: RegExpExecArray | null;
  while ((m = re.exec(stripped)) !== null) {
    const name = m[1];
    const argsRaw = m[2].trim();
    if (name === "constructor" || name === "fallback" || name === "receive") continue;
    const types = argsRaw.length === 0
      ? []
      : argsRaw
          .split(",")
          .map((seg) => seg.trim().split(/\s+/)[0])
          .filter(Boolean);
    const sig = `${name}(${types.join(",")})`;
    out.add(sig);
  }
  return Array.from(out);
}

async function dappScan(chainId: number, address: string): Promise<ScanResponse | null> {
  try {
    const resp = await runOkx<ScanResponse>(
      "security",
      "dapp-scan",
      ["--chain", chainId.toString(), "--address", address],
      { reason: "audit-oracle dapp-scan", timeoutMs: SCAN_TIMEOUT_MS },
    );
    if (!resp.ok) return null;
    return resp.data as ScanResponse;
  } catch (e) {
    log.debug({ err: (e as Error).message }, "dapp-scan threw");
    return null;
  }
}

async function sigScan(signature: string): Promise<ScanResponse | null> {
  try {
    const resp = await runOkx<ScanResponse>(
      "security",
      "sig-scan",
      ["--signature", signature],
      { reason: `audit-oracle sig-scan ${signature}`, timeoutMs: SCAN_TIMEOUT_MS },
    );
    if (!resp.ok) return null;
    return resp.data as ScanResponse;
  } catch {
    return null;
  }
}

export async function scanContract(
  chainId: number,
  address: string,
  source: string,
): Promise<RiskScanResult> {
  const findings: AuditFinding[] = [];

  // 1. dapp-scan on contract address
  const dapp = await dappScan(chainId, address);
  if (!dapp) {
    findings.push({
      id: "F-okx-dapp-unavailable",
      severity: "LOW",
      source: "okx-security",
      title: "okx-security dapp-scan unavailable",
      description:
        "The okx-security dapp-scan returned no response within the timeout window. " +
        "Treat as inconclusive; LLM analysis is the primary signal for this audit.",
    });
  } else {
    const level = readLevel(dapp);
    const risks = (dapp.risks ?? dapp.items ?? []) as Array<{ title?: string; description?: string }>;
    const tag = dapp.tags?.[0] ?? risks[0]?.title ?? "no specific tag";
    findings.push({
      id: "F-okx-dapp",
      severity: levelToSeverity(level),
      source: "okx-security",
      title: `okx-security dapp-scan: ${level.toUpperCase()}`,
      description: `Tag: ${tag}. ${risks[0]?.description ?? "No further detail returned by scanner."}`,
    });
  }

  // 2. sig-scan on each public selector (parallel, capped to 16 to limit CLI fan-out)
  const sigs = extractSelectors(source).slice(0, 16);
  const sigScans: Array<{ selector: string; resp?: ScanResponse }> = [];
  if (sigs.length > 0) {
    const results = await Promise.all(sigs.map((s) => sigScan(s).then((r) => ({ selector: s, resp: r ?? undefined }))));
    for (const r of results) {
      sigScans.push(r);
      if (!r.resp) continue;
      const level = readLevel(r.resp);
      if (level === "block" || level === "warn") {
        const risks = (r.resp.risks ?? r.resp.items ?? []) as Array<{ title?: string }>;
        findings.push({
          id: `F-okx-sig-${r.selector}`,
          severity: levelToSeverity(level),
          source: "okx-security",
          title: `Suspicious selector: ${r.selector}`,
          description: `okx-security sig-scan flagged ${level.toUpperCase()} on ${r.selector}: ${risks[0]?.title ?? "matches known abuse pattern"}.`,
        });
      }
    }
  }

  return { findings, dappScan: dapp ?? undefined, sigScans };
}
