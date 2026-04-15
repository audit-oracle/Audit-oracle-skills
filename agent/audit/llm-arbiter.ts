/**
 * Cross-validate Claude vs OKX LLM findings, plus the okx-security findings.
 *
 *   - Dedup by (swcId, file:lineStart) — falling back to fuzzy title match
 *   - Severity reconcile: when both engines report the same root cause,
 *     keep the higher severity and tag source "both"
 *   - Disagreements: same location but different severity OR engine A reports
 *     CRITICAL/HIGH and engine B silently passes → recorded in
 *     `disagreements` so the report can present both views
 *   - Agreement score: |intersect| / |union|, computed only over LLM findings
 *     (security scanner findings are auxiliary)
 */
import type { AuditFinding } from "./pipeline.js";

export interface ArbiterResult {
  merged: AuditFinding[];
  consensus: { agreement: number | null; disagreements: ArbiterDisagreement[] };
}

export interface ArbiterDisagreement {
  kind: "severity-mismatch" | "single-source-high";
  bucket: string;
  claude?: AuditFinding;
  okx?: AuditFinding;
  note: string;
}

const SEVERITY_RANK: Record<AuditFinding["severity"], number> = {
  CRITICAL: 4,
  HIGH: 3,
  MED: 2,
  LOW: 1,
  INFO: 0,
};

function bucketKey(f: AuditFinding): string {
  if (f.swcId) return `swc:${f.swcId}`;
  if (f.location) return `loc:${f.location.file}:${f.location.lines[0]}`;
  // Title-based bucket: lowercased + first ~40 chars of normalized words
  const norm = f.title.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return `t:${norm.slice(0, 60)}`;
}

function maxSeverity(a: AuditFinding["severity"], b: AuditFinding["severity"]): AuditFinding["severity"] {
  return SEVERITY_RANK[a] >= SEVERITY_RANK[b] ? a : b;
}

export function merge(
  claudeFindings: AuditFinding[],
  okxFindings: AuditFinding[],
  scannerFindings: AuditFinding[],
): ArbiterResult {
  const claudeBuckets = new Map<string, AuditFinding>();
  const okxBuckets = new Map<string, AuditFinding>();
  for (const f of claudeFindings) claudeBuckets.set(bucketKey(f), f);
  for (const f of okxFindings) okxBuckets.set(bucketKey(f), f);

  const allKeys = new Set<string>([...claudeBuckets.keys(), ...okxBuckets.keys()]);
  const intersect = new Set<string>();
  for (const k of allKeys) {
    if (claudeBuckets.has(k) && okxBuckets.has(k)) intersect.add(k);
  }

  const merged: AuditFinding[] = [];
  const disagreements: ArbiterDisagreement[] = [];

  for (const key of allKeys) {
    const cl = claudeBuckets.get(key);
    const ok = okxBuckets.get(key);

    if (cl && ok) {
      const sev = maxSeverity(cl.severity, ok.severity);
      merged.push({
        id: `merged-${key}`,
        severity: sev,
        source: "both",
        title: cl.title.length >= ok.title.length ? cl.title : ok.title,
        description: `[Claude] ${cl.description}\n\n[OKX] ${ok.description}`,
        location: cl.location ?? ok.location,
        swcId: cl.swcId ?? ok.swcId,
      });
      if (cl.severity !== ok.severity) {
        disagreements.push({
          kind: "severity-mismatch",
          bucket: key,
          claude: cl,
          okx: ok,
          note: `Claude=${cl.severity}, OKX=${ok.severity}; reported max (${sev})`,
        });
      }
    } else if (cl) {
      merged.push(cl);
      if (SEVERITY_RANK[cl.severity] >= SEVERITY_RANK.HIGH) {
        disagreements.push({
          kind: "single-source-high",
          bucket: key,
          claude: cl,
          note: `Only Claude flagged this ${cl.severity}-severity issue`,
        });
      }
    } else if (ok) {
      merged.push(ok);
      if (SEVERITY_RANK[ok.severity] >= SEVERITY_RANK.HIGH) {
        disagreements.push({
          kind: "single-source-high",
          bucket: key,
          okx: ok,
          note: `Only OKX flagged this ${ok.severity}-severity issue`,
        });
      }
    }
  }

  // Append scanner findings (already deduplicated within their own source)
  for (const f of scannerFindings) merged.push(f);

  let agreement: number | null = null;
  if (claudeBuckets.size > 0 || okxBuckets.size > 0) {
    if (allKeys.size === 0) agreement = 1;
    else agreement = intersect.size / allKeys.size;
  }

  return { merged, consensus: { agreement, disagreements } };
}
