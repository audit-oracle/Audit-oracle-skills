#!/usr/bin/env tsx
/**
 * Deploy AuditLog.sol to X Layer.
 *
 * Wraps `forge create` so we keep a single source of truth in TS for env vars
 * and post-deploy actions (write address back to .env).
 *
 * Prereq: forge installed; AUDIT_FEE_RECEIVER + DEMO_EOA_PRIVATE_KEY in env.
 */
import { execa } from "execa";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { getConfig } from "../agent/config.js";

async function main() {
  const cfg = getConfig();
  if (!cfg.AUDIT_FEE_RECEIVER) throw new Error("AUDIT_FEE_RECEIVER missing");
  if (!cfg.DEMO_EOA_PRIVATE_KEY) throw new Error("DEMO_EOA_PRIVATE_KEY missing (deployer key)");

  console.log("→ deploying AuditLog to X Layer");
  console.log(`  rpc:  ${cfg.XLAYER_RPC_URL}`);
  console.log(`  admin: ${cfg.AUDIT_FEE_RECEIVER}`);

  const { stdout, stderr, exitCode } = await execa(
    "forge",
    [
      "create",
      "--rpc-url", cfg.XLAYER_RPC_URL,
      "--private-key", cfg.DEMO_EOA_PRIVATE_KEY,
      "--broadcast",
      "src/AuditLog.sol:AuditLog",
      "--constructor-args", cfg.AUDIT_FEE_RECEIVER,
    ],
    { cwd: "./contracts", reject: false },
  );

  if (exitCode !== 0) {
    console.error(stderr);
    throw new Error(`forge create failed (exit ${exitCode})`);
  }

  console.log(stdout);

  const match = stdout.match(/Deployed to:\s*(0x[a-fA-F0-9]{40})/);
  if (!match) {
    throw new Error("could not parse deployed address from forge output");
  }
  const addr = match[1];
  console.log(`✓ AuditLog deployed at ${addr}`);

  // Write back to .env
  const envPath = "./.env";
  if (existsSync(envPath)) {
    let env = readFileSync(envPath, "utf8");
    if (env.match(/^AUDIT_LOG_ADDRESS=/m)) {
      env = env.replace(/^AUDIT_LOG_ADDRESS=.*$/m, `AUDIT_LOG_ADDRESS=${addr}`);
    } else {
      env += `\nAUDIT_LOG_ADDRESS=${addr}\n`;
    }
    writeFileSync(envPath, env);
    console.log(`✓ wrote AUDIT_LOG_ADDRESS to .env`);
  } else {
    console.log(`! .env not found — set AUDIT_LOG_ADDRESS=${addr} manually`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
