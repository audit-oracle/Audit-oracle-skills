#!/usr/bin/env tsx
/**
 * EIP-7702 demo: caller agent batches three operations in ONE tx after a
 * Audit-Oracle audit returns PASS:
 *
 *   1. USDC.approve(audit-receiver, futureFee)         — pre-auth next audit
 *   2. USDC.approve(downstreamProtocol, allowance)     — typical post-audit op
 *   3. USDC.approve(0xdead, 0)                         — placeholder downstream call
 *
 * Compares gas vs the equivalent 3 individual transactions. Reports both
 * absolute gasUsed and the % saved by atomic batching.
 *
 * Usage:
 *   pnpm demo:7702
 */
import { encodeFunctionData, parseAbi, type Hex } from "viem";
import { getConfig } from "../agent/config.js";
import { executeBatch } from "../agent/eip7702/batch-executor.js";

const USDC_ABI = parseAbi(["function approve(address spender, uint256 amount) returns (bool)"]);

async function main() {
  const cfg = getConfig();
  if (!cfg.DEMO_EOA_PRIVATE_KEY) throw new Error("DEMO_EOA_PRIVATE_KEY required for 7702 demo");
  if (!cfg.BATCH_CALL_DELEGATE_ADDRESS) throw new Error("BATCH_CALL_DELEGATE_ADDRESS required");

  const usdc = cfg.USDC_XLAYER_ADDRESS as Hex;
  const receiver =
    (cfg.AUDIT_FEE_RECEIVER as Hex) || ("0x000000000000000000000000000000000000dEaD" as Hex);

  const calls = [
    {
      to: usdc,
      value: 0n,
      data: encodeFunctionData({ abi: USDC_ABI, functionName: "approve", args: [receiver, cfg.AUDIT_FEE_DEEP] }),
    },
    {
      to: usdc,
      value: 0n,
      data: encodeFunctionData({ abi: USDC_ABI, functionName: "approve", args: [receiver, 0n] }),
    },
    {
      to: usdc,
      value: 0n,
      data: encodeFunctionData({
        abi: USDC_ABI,
        functionName: "approve",
        args: ["0x000000000000000000000000000000000000dEaD" as Hex, 0n],
      }),
    },
  ];

  console.log("┌─ EIP-7702 Audit-Oracle batch demo ─────────────");
  console.log(`│ delegate:  ${cfg.BATCH_CALL_DELEGATE_ADDRESS}`);
  console.log(`│ usdc:      ${usdc}`);
  console.log(`│ receiver:  ${receiver}`);
  console.log(`│ batched:   ${calls.length} calls`);
  console.log("└────────────────────────────────────────────────");

  const result = await executeBatch(calls);
  if (!result.ok) {
    console.error("FAILED:", result.error);
    process.exit(1);
  }

  console.log("\n┌─ Result ──────────────────────────────────────");
  console.log(`│ mode:        ${result.mode}`);
  console.log(`│ tx hash:     ${result.hash}`);
  console.log(`│ gasUsed:     ${result.gasUsed.toString()}`);
  console.log(`│ baseline:    ${(result.perCallGasEstimate * BigInt(calls.length)).toString()} (3× ${result.perCallGasEstimate.toString()})`);
  console.log(`│ savings:     ${result.savingsPct.toFixed(1)}%`);
  console.log("└────────────────────────────────────────────────");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
