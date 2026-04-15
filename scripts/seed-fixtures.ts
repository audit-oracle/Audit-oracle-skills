#!/usr/bin/env tsx
/**
 * Deterministic demo fixtures: a small set of known-vulnerability contracts
 * that the demo runs through end-to-end, accumulating AuditLog entries on
 * X Layer. The output is a JSON manifest the README links to so judges can
 * verify each tx hash on the explorer.
 *
 * Populate FIXTURES below with chain-specific addresses you've sourced from
 * SWC examples / known incident post-mortems. The script will:
 *   1. POST /audit (deep) for each entry
 *   2. Pay via x402 client helper
 *   3. Print a markdown table of {target, vuln, score, verdict, txHash}
 *
 * Usage:  pnpm seed:fixtures
 */
import { payAndAudit } from "../agent/x402/client-pay.js";

interface Fixture {
  label: string;
  chainId: number;
  address: string;
  expectedSwc?: string;
  comment: string;
}

const FIXTURES: Fixture[] = [
  // Replace with real X Layer addresses. The Audit-Oracle pipeline degrades
  // gracefully (sourceMissing:true) for unverified contracts so even
  // placeholders produce a runnable demo — they just won't show LLM findings.
  {
    label: "Reentrancy / classic Vault",
    chainId: 196,
    address: "0x000000000000000000000000000000000000dEaD",
    expectedSwc: "SWC-107",
    comment: "Replace with a verified contract address that uses external call before state update",
  },
  {
    label: "Unchecked low-level call",
    chainId: 196,
    address: "0x000000000000000000000000000000000000dEaD",
    expectedSwc: "SWC-104",
    comment: "Replace with a verified contract that uses .call without checking return value",
  },
  {
    label: "tx.origin auth bypass",
    chainId: 196,
    address: "0x000000000000000000000000000000000000dEaD",
    expectedSwc: "SWC-115",
    comment: "Replace with a verified contract that authorizes via tx.origin",
  },
];

const BASE_URL = process.env.AUDIT_ORACLE_URL ?? "http://localhost:7878";

async function main() {
  console.log("# Audit-Oracle fixture run\n");
  console.log("| # | Label | Address | Verdict | Score | Audit tx |");
  console.log("|---|-------|---------|---------|-------|----------|");
  for (let i = 0; i < FIXTURES.length; i++) {
    const f = FIXTURES[i];
    try {
      const res = await payAndAudit({
        baseUrl: BASE_URL,
        chainId: f.chainId,
        contractAddress: f.address,
        depth: "deep",
      });
      const r = res.report as {
        verdict?: string;
        score?: number;
        onchain?: { auditLogTxHash?: string };
      };
      console.log(
        `| ${i + 1} | ${f.label} | \`${f.address}\` | **${r.verdict ?? "?"}** | ${r.score ?? "?"} | \`${r.onchain?.auditLogTxHash ?? "—"}\` |`,
      );
    } catch (e) {
      console.log(`| ${i + 1} | ${f.label} | \`${f.address}\` | ERROR | — | \`${(e as Error).message.slice(0, 60)}\` |`);
    }
  }
  console.log("\nAll fixture entries above are queryable on-chain via:");
  console.log("```");
  console.log(`cast call $AUDIT_LOG_ADDRESS 'count() (uint256)' --rpc-url $XLAYER_RPC_URL`);
  console.log("```");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
