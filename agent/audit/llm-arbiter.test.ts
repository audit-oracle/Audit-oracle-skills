import { describe, it, expect } from "vitest";
import { merge } from "./llm-arbiter.js";
import type { AuditFinding } from "./pipeline.js";

const claudeF = (id: string, severity: AuditFinding["severity"], swcId?: string, title = "Reentrancy"): AuditFinding => ({
  id, severity, source: "claude-llm", title, description: "claude says...",
  ...(swcId ? { swcId } : {}),
});

const okxF = (id: string, severity: AuditFinding["severity"], swcId?: string, title = "Reentrancy"): AuditFinding => ({
  id, severity, source: "okx-llm", title, description: "okx says...",
  ...(swcId ? { swcId } : {}),
});

describe("llm-arbiter.merge", () => {
  it("dedupes by SWC ID and tags source 'both' with max severity", () => {
    const r = merge(
      [claudeF("c1", "HIGH", "SWC-107")],
      [okxF("o1", "CRITICAL", "SWC-107")],
      [],
    );
    expect(r.merged.length).toBe(1);
    expect(r.merged[0].source).toBe("both");
    expect(r.merged[0].severity).toBe("CRITICAL");
    expect(r.consensus.disagreements.length).toBe(1);
    expect(r.consensus.disagreements[0].kind).toBe("severity-mismatch");
  });

  it("agreement = 1 when all findings overlap", () => {
    const r = merge(
      [claudeF("c1", "HIGH", "SWC-107"), claudeF("c2", "MED", "SWC-104")],
      [okxF("o1", "HIGH", "SWC-107"), okxF("o2", "MED", "SWC-104")],
      [],
    );
    expect(r.consensus.agreement).toBe(1);
    expect(r.consensus.disagreements.length).toBe(0);
  });

  it("flags single-source HIGH/CRITICAL findings as disagreement", () => {
    const r = merge(
      [claudeF("c1", "CRITICAL", "SWC-107")],
      [],
      [],
    );
    expect(r.merged.length).toBe(1);
    expect(r.consensus.disagreements.some((d) => d.kind === "single-source-high")).toBe(true);
  });

  it("does NOT flag single-source LOW/INFO as disagreement", () => {
    const r = merge(
      [claudeF("c1", "LOW", "SWC-103")],
      [],
      [],
    );
    expect(r.consensus.disagreements.length).toBe(0);
  });

  it("appends scanner findings without merging", () => {
    const scanner: AuditFinding = {
      id: "F-okx-dapp",
      severity: "MED",
      source: "okx-security",
      title: "okx-security dapp-scan",
      description: "scan...",
    };
    const r = merge([], [], [scanner]);
    expect(r.merged.length).toBe(1);
    expect(r.merged[0].source).toBe("okx-security");
  });

  it("agreement is null when no LLM findings (only scanner)", () => {
    const r = merge([], [], [{ id: "x", severity: "INFO", source: "okx-security", title: "t", description: "d" }]);
    expect(r.consensus.agreement).toBeNull();
  });
});
