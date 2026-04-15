/**
 * Composite security scoring + verdict band assignment.
 *
 * Score: 100 - sum(severityWeights). Floors at 0.
 * Verdict bands:  PASS ≥80, WARN ≥50, BLOCK <50.
 * Critical findings always force at most WARN; ≥2 critical force BLOCK.
 */
import type { AuditFinding } from "./pipeline.js";

const WEIGHTS: Record<AuditFinding["severity"], number> = {
  CRITICAL: 40,
  HIGH: 20,
  MED: 8,
  LOW: 2,
  INFO: 0,
};

export function computeScore(findings: AuditFinding[]): number {
  const sum = findings.reduce((acc, f) => acc + (WEIGHTS[f.severity] ?? 0), 0);
  return Math.max(0, 100 - sum);
}

export function computeVerdict(
  score: number,
  findings: AuditFinding[],
): "PASS" | "WARN" | "BLOCK" {
  const criticalCount = findings.filter((f) => f.severity === "CRITICAL").length;
  if (criticalCount >= 2) return "BLOCK";
  if (criticalCount >= 1) return score < 50 ? "BLOCK" : "WARN";
  if (score >= 80) return "PASS";
  if (score >= 50) return "WARN";
  return "BLOCK";
}

export function verdictCode(v: "PASS" | "WARN" | "BLOCK"): 0 | 1 | 2 {
  if (v === "PASS") return 0;
  if (v === "WARN") return 1;
  return 2;
}
