import { describe, it, expect } from "vitest";
import { makeReportId } from "./report.js";

describe("makeReportId", () => {
  it("produces the same id for the same inputs", () => {
    const a = makeReportId({
      chainId: 196,
      contract: "0xAaA",
      source: { ok: true, contract: "0xAaA", chainId: 196, source: "", files: {}, lineCount: 0, language: "Solidity", origin: "okx-explorer", sourceMissing: false },
      scan: { findings: [], sigScans: [] },
      claude: { findings: [], summary: "", stats: { model: "x", inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheCreate: 0 } },
      okx: { findings: [], summary: "", stats: { model: "x" } },
      arbiter: { merged: [], consensus: { agreement: null, disagreements: [] } },
      payment: { txHash: "0xtx", payer: "0xp", amount: "100000", depth: "quick" },
    });
    const b = makeReportId({
      chainId: 196,
      contract: "0xAAA",  // case-insensitive
      source: { ok: true, contract: "0xAAA", chainId: 196, source: "", files: {}, lineCount: 0, language: "Solidity", origin: "okx-explorer", sourceMissing: false },
      scan: { findings: [], sigScans: [] },
      claude: { findings: [], summary: "", stats: { model: "x", inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheCreate: 0 } },
      okx: { findings: [], summary: "", stats: { model: "x" } },
      arbiter: { merged: [], consensus: { agreement: null, disagreements: [] } },
      payment: { txHash: "0xtx", payer: "0xp", amount: "100000", depth: "quick" },
    });
    expect(a).toBe(b);
    expect(a).toHaveLength(64);
  });

  it("produces a different id when payment txHash changes", () => {
    const base = {
      chainId: 196 as const,
      contract: "0xC",
      source: { ok: true as const, contract: "0xC", chainId: 196, source: "", files: {}, lineCount: 0, language: "Solidity" as const, origin: "okx-explorer" as const, sourceMissing: false },
      scan: { findings: [], sigScans: [] },
      claude: { findings: [], summary: "", stats: { model: "x", inputTokens: 0, outputTokens: 0, cacheRead: 0, cacheCreate: 0 } },
      okx: { findings: [], summary: "", stats: { model: "x" } },
      arbiter: { merged: [], consensus: { agreement: null, disagreements: [] } },
    };
    const a = makeReportId({ ...base, payment: { txHash: "0xtx1", payer: "0xp", amount: "1", depth: "quick" } });
    const b = makeReportId({ ...base, payment: { txHash: "0xtx2", payer: "0xp", amount: "1", depth: "quick" } });
    expect(a).not.toBe(b);
  });
});
