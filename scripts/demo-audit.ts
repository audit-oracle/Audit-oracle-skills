#!/usr/bin/env tsx
/**
 * End-to-end demo: caller agent pays via x402 and receives an audit report.
 *
 * Usage:
 *   pnpm demo:audit -- --target 0x<addr> [--depth quick|deep] [--baseUrl http://localhost:7878]
 *
 * Prereqs:
 *   - agent server running (pnpm agent)
 *   - onchainos CLI authenticated (TEE wallet)
 *   - caller's TEE wallet holds USDC on X Layer
 */
import { payAndAudit } from "../agent/x402/client-pay.js";

function arg(flag: string, fallback?: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1) return fallback;
  return process.argv[i + 1];
}

async function main() {
  const target = arg("--target") ?? arg("--contract");
  if (!target) {
    console.error("usage: pnpm demo:audit -- --target 0x<addr> [--depth quick|deep] [--chain 196] [--baseUrl ...]");
    process.exit(1);
  }
  const depth = (arg("--depth") ?? "quick") as "quick" | "deep";
  const chainId = Number(arg("--chain") ?? "196");
  const baseUrl = arg("--baseUrl") ?? "http://localhost:7878";

  console.log("┌─ Audit-Oracle x402 demo ──────────────────");
  console.log(`│ target:  ${target}`);
  console.log(`│ chain:   ${chainId}`);
  console.log(`│ depth:   ${depth}`);
  console.log(`│ baseUrl: ${baseUrl}`);
  console.log("└──────────────────────────────────────────");

  const t0 = Date.now();
  const result = await payAndAudit({ baseUrl, chainId, contractAddress: target, depth });
  const elapsed = Date.now() - t0;

  console.log("\n┌─ Audit complete ─────────────────────────");
  console.log(`│ reportId:       ${result.reportId}`);
  console.log(`│ paymentTxHash:  ${result.paymentTxHash}`);
  console.log(`│ elapsed:        ${elapsed}ms`);
  console.log("└──────────────────────────────────────────");
  console.log("\nReport JSON:");
  console.log(JSON.stringify(result.report, null, 2));
}

main().catch((e) => {
  console.error("FAILED:", (e as Error).message);
  process.exit(1);
});
