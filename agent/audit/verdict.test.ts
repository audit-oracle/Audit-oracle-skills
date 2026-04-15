import { describe, it, expect } from "vitest";
import { computeScore, computeVerdict, verdictCode } from "./verdict.js";
import type { AuditFinding } from "./pipeline.js";

const f = (severity: AuditFinding["severity"]): AuditFinding => ({
  id: "x",
  severity,
  source: "claude-llm",
  title: "x",
  description: "y",
});

describe("verdict.computeScore", () => {
  it("returns 100 when no findings", () => {
    expect(computeScore([])).toBe(100);
  });

  it("subtracts weighted severities", () => {
    expect(computeScore([f("LOW"), f("LOW"), f("MED")])).toBe(100 - 2 - 2 - 8);
  });

  it("floors at 0", () => {
    const many = Array.from({ length: 10 }, () => f("CRITICAL"));
    expect(computeScore(many)).toBe(0);
  });
});

describe("verdict.computeVerdict", () => {
  it("PASS at high score with no critical", () => {
    expect(computeVerdict(95, [f("LOW")])).toBe("PASS");
  });

  it("WARN at mid score with no critical", () => {
    expect(computeVerdict(70, [f("MED"), f("MED")])).toBe("WARN");
  });

  it("BLOCK below 50 with no critical", () => {
    expect(computeVerdict(40, [])).toBe("BLOCK");
  });

  it("one critical → at most WARN", () => {
    // Score=60, one critical → WARN even though score≥50 thanks to critical guard
    expect(computeVerdict(60, [f("CRITICAL")])).toBe("WARN");
  });

  it("two criticals → BLOCK regardless of score", () => {
    expect(computeVerdict(99, [f("CRITICAL"), f("CRITICAL")])).toBe("BLOCK");
  });

  it("verdictCode maps to enum values", () => {
    expect(verdictCode("PASS")).toBe(0);
    expect(verdictCode("WARN")).toBe(1);
    expect(verdictCode("BLOCK")).toBe(2);
  });
});
