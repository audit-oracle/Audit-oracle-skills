#!/usr/bin/env tsx
/**
 * Audit-Oracle MCP server (stdio transport).
 *
 * Run as a separate process:  `pnpm agent:mcp`
 *
 * Exposes 4 tools to MCP clients (Claude Desktop, Cursor, etc.):
 *   - audit_contract(chainId, address, depth?)  → AuditReport
 *   - get_report(reportId)                      → AuditReport
 *   - list_recent(n)                            → on-chain Record[]
 *   - explain_finding(reportId, findingId)      → plain-language explanation
 *
 * MCP path bypasses the x402 gate (stdio clients can't replay 402): the agent's
 * own TEE wallet absorbs the audit cost and the calling agent is recorded as
 * `payer = agent`. This keeps MCP usable while the HTTP path stays the
 * canonical "agent-to-agent x402" demo surface.
 *
 * IMPORTANT: stdio is the transport — anything written to stdout that isn't
 * MCP framing corrupts the protocol. We force the logger to file-only.
 */
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? "warn";
process.env.MCP_STDIO = "1";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { runAudit, type AuditReport } from "../audit/pipeline.js";
import { getPublicClient } from "../lib/viem-clients.js";
import { getConfig } from "../config.js";
import { parseAbi, getAddress, type Address } from "viem";

const AUDIT_LOG_ABI = parseAbi([
  "function getRecent(uint256 n) view returns ((uint40 timestamp, bytes32 reportId, address contractAudited, uint8 verdict, uint8 score, address payer, string ipfsCid)[])",
  "function getByReportId(bytes32 reportId) view returns ((uint40 timestamp, bytes32 reportId, address contractAudited, uint8 verdict, uint8 score, address payer, string ipfsCid))",
  "function count() view returns (uint256)",
]);

const reportCache = new Map<string, AuditReport>();

const TOOLS = [
  {
    name: "audit_contract",
    description:
      "Run a smart-contract audit via Audit-Oracle. Returns a JSON report with severity-graded findings, a 0-100 security score, and a PASS/WARN/BLOCK verdict. The audit combines OKX risk detection with dual-LLM source code review (Claude + OKX Onchain OS LLM).",
    inputSchema: {
      type: "object",
      properties: {
        chainId: { type: "number", description: "Chain ID, e.g. 196 for X Layer" },
        address: { type: "string", description: "Contract address (0x...)" },
        depth: {
          type: "string",
          enum: ["quick", "deep"],
          description: "quick = Claude only; deep = dual engine + cross-validation",
        },
      },
      required: ["chainId", "address"],
    },
  },
  {
    name: "get_report",
    description: "Fetch a previously-generated AuditReport by its sha256 reportId.",
    inputSchema: {
      type: "object",
      properties: { reportId: { type: "string", description: "sha256 hex (no 0x prefix)" } },
      required: ["reportId"],
    },
  },
  {
    name: "list_recent",
    description:
      "List the most recent N audits as recorded on the X Layer AuditLog contract. Source of truth — survives server restarts.",
    inputSchema: {
      type: "object",
      properties: { n: { type: "number", description: "How many recent records (default 10)" } },
    },
  },
  {
    name: "explain_finding",
    description: "Return a plain-language explanation of a specific finding within a report.",
    inputSchema: {
      type: "object",
      properties: {
        reportId: { type: "string" },
        findingId: { type: "string" },
      },
      required: ["reportId", "findingId"],
    },
  },
];

async function fetchOnChainRecent(n: number) {
  const cfg = getConfig();
  if (!cfg.AUDIT_LOG_ADDRESS) return [];
  const pub = getPublicClient();
  const addr = getAddress(cfg.AUDIT_LOG_ADDRESS) as Address;
  return pub.readContract({
    address: addr,
    abi: AUDIT_LOG_ABI,
    functionName: "getRecent",
    args: [BigInt(Math.max(1, Math.min(100, n)))],
  });
}

async function handleAudit(args: { chainId: number; address: string; depth?: "quick" | "deep" }) {
  const report = await runAudit({
    chainId: args.chainId,
    contractAddress: args.address,
    depth: args.depth ?? "quick",
    // No payment in MCP path — server eats the cost; payer is omitted, so the
    // pipeline skips on-chain logging (which requires payer).
  });
  reportCache.set(report.reportId, report);
  return report;
}

function explainFindingText(report: AuditReport, findingId: string): string {
  const f = report.findings.find((x) => x.id === findingId);
  if (!f) return `finding "${findingId}" not present in report ${report.reportId}`;
  const lines: string[] = [
    `[${f.severity}] ${f.title}`,
    `Source: ${f.source}${f.swcId ? ` · ${f.swcId} (https://swcregistry.io/docs/${f.swcId})` : ""}`,
    f.location ? `Location: ${f.location.file}:${f.location.lines[0]}-${f.location.lines[1]}` : "Location: not reported",
    "",
    f.description,
  ];
  return lines.join("\n");
}

export async function startMcp() {
  const server = new Server(
    { name: "audit-oracle", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const { name, arguments: args } = req.params;
    try {
      if (name === "audit_contract") {
        const a = args as { chainId: number; address: string; depth?: "quick" | "deep" };
        const report = await handleAudit(a);
        return { content: [{ type: "text", text: JSON.stringify(report, null, 2) }] };
      }
      if (name === "get_report") {
        const a = args as { reportId: string };
        const r = reportCache.get(a.reportId);
        if (!r) return { content: [{ type: "text", text: `report ${a.reportId} not in cache` }], isError: true };
        return { content: [{ type: "text", text: JSON.stringify(r, null, 2) }] };
      }
      if (name === "list_recent") {
        const a = (args as { n?: number }) ?? {};
        const records = await fetchOnChainRecent(a.n ?? 10);
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify(
                records.map((r) => ({
                  timestamp: Number(r.timestamp),
                  reportId: r.reportId,
                  contractAudited: r.contractAudited,
                  verdict: ["PASS", "WARN", "BLOCK"][r.verdict] ?? r.verdict,
                  score: r.score,
                  payer: r.payer,
                  ipfsCid: r.ipfsCid,
                })),
                null,
                2,
              ),
            },
          ],
        };
      }
      if (name === "explain_finding") {
        const a = args as { reportId: string; findingId: string };
        const r = reportCache.get(a.reportId);
        if (!r) return { content: [{ type: "text", text: `report ${a.reportId} not in cache` }], isError: true };
        return { content: [{ type: "text", text: explainFindingText(r, a.findingId) }] };
      }
      return { content: [{ type: "text", text: `unknown tool: ${name}` }], isError: true };
    } catch (e) {
      return {
        content: [{ type: "text", text: `tool ${name} threw: ${(e as Error).message}` }],
        isError: true,
      };
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isMain = typeof process !== "undefined" && process.argv[1]?.includes("mcp");
if (isMain) {
  startMcp().catch((e) => {
    process.stderr.write(`mcp server failed: ${(e as Error).message}\n`);
    process.exit(1);
  });
}
