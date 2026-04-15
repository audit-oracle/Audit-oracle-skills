#!/usr/bin/env tsx
/**
 * Audit-Oracle agent entry point.
 *
 * Boots the HTTP API and (when MCP_ENABLED=true) the MCP stdio server in the
 * same process so a single `pnpm agent` brings the whole service up.
 */
import { start as startApi } from "./api/server.js";
import { getConfig } from "./config.js";
import { getLogger } from "./lib/logger.js";

const log = getLogger("entry");

async function main() {
  const cfg = getConfig();
  log.info(
    {
      port: cfg.AGENT_API_PORT,
      mcp: cfg.MCP_ENABLED,
      contract: cfg.AUDIT_LOG_ADDRESS,
      chainId: cfg.XLAYER_CHAIN_ID,
    },
    "Audit-Oracle starting",
  );
  startApi();
  if (cfg.MCP_ENABLED) {
    log.info("MCP_ENABLED=true — run `pnpm agent:mcp` in a separate process for stdio MCP server");
  }
}

main().catch((e) => {
  log.error({ err: (e as Error).message, stack: (e as Error).stack }, "fatal");
  process.exit(1);
});
