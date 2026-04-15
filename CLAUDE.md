# Audit-Oracle — agent context

This repo is an OKX Onchain OS hackathon entry. It is an HTTP service that other AI agents call to buy a smart-contract audit, paid via x402 micropayments on X Layer. See `README.md` for the user-facing overview.

## Mental model

- **Calling agent** (external) hits `POST /audit` → gets HTTP 402 → signs USDC via `okx-x402-payment` in its TEE → retries with `X-Payment` header → receives `AuditReport`.
- **Audit-Oracle agent** (this repo) verifies the payment on-chain, runs the 6-step pipeline (source-loader → okx-security risk-scan → dual LLM (Claude + OKX) → arbiter → report assembly → AuditLog.logAudit), returns JSON.
- **AuditLog contract** on X Layer (chainId 196) is the canonical record. Off-chain JSON is a richer view of the same audit.
- **Tiered pricing:** `depth=quick` → 0.1 USDC, Claude only. `depth=deep` → 0.5 USDC, dual engine + cross-validation.

## Code map

| Where | What |
|-------|------|
| `agent/api/server.ts` | Hono HTTP API. The `/audit` route is the dual-state x402 gate |
| `agent/audit/pipeline.ts` | Orchestrator — every audit runs through `runAudit()` |
| `agent/audit/llm-arbiter.ts` | Merges Claude + OKX LLM + scanner findings, computes consensus |
| `agent/x402/server-challenge.ts` + `verify-payment.ts` + `nonce-store.ts` | The x402 protocol surface — read these first when changing payment behavior |
| `agent/lib/okx-cli.ts` | One channel for all `onchainos` skill invocations (handles exit-code 2 = "confirming") |
| `agent/mcp/server.ts` | MCP stdio server, separate process (`pnpm agent:mcp`) |
| `agent/monitor/watcher.ts` | EIP-1967 + bytecode poll loop, auto-fires deep audits on upgrade |
| `agent/eip7702/batch-executor.ts` | EIP-7702 demo path (with Multicall fallback) |
| `agent/audit/prompts.ts` | **Static** system + SWC rubric. NEVER interpolate runtime data here — busts Claude prompt cache |
| `contracts/src/AuditLog.sol` | Append-only ledger; `onlyAdmin` writer (TEE wallet); public reads |
| `contracts/src/BatchCallDelegate.sol` | EIP-7702 delegate / Multicall executor |

## Commands

```bash
pnpm install
pnpm deploy:contract             # forge create AuditLog → write address back to .env
pnpm agent                       # HTTP server on :7878
pnpm agent:mcp                   # MCP stdio server (separate process)
pnpm demo:audit -- --target 0x… --depth deep
pnpm demo:7702
pnpm seed:fixtures               # populate AuditLog with a few demo entries
pnpm test                        # vitest
pnpm typecheck                   # tsc --noEmit
pnpm contracts:test              # forge test
```

## Required env vars (see `.env.example`)

`XLAYER_RPC_URL`, `USDC_XLAYER_ADDRESS`, `AUDIT_LOG_ADDRESS`, `AUDIT_FEE_RECEIVER`, `AUDIT_FEE_QUICK`, `AUDIT_FEE_DEEP`, `ANTHROPIC_API_KEY`, `CLAUDE_MODEL`, `OKX_LLM_ENDPOINT`, `OKX_LLM_API_KEY`, `DEMO_EOA_PRIVATE_KEY` (deploys + 7702 demo only), `BATCH_CALL_DELEGATE_ADDRESS`.

## Conventions

- TypeScript strict, ESM (`"type": "module"`); imports use `.js` extensions to satisfy the bundler resolver.
- All money amounts as **strings or bigint** (USDC is 6dp). Never use `Number` arithmetic.
- All `onchainos wallet` / `payment` / `swap` calls must pass `--force` (otherwise CLI exits 2 awaiting confirm).
- Logger writes to `LOG_PATH` JSONL + pino-pretty stdout. The MCP server overrides `LOG_LEVEL=warn` to keep stdout clean for stdio framing.
- Tests live next to the file they test (`*.test.ts`) and never touch the network or CLI.

## Things that are easy to break

- **x402 nonce-store**: must `claim()` before sending the on-chain settle tx; release on failure. See `agent/x402/nonce-store.ts`.
- **Prompt cache invalidation**: editing `agent/audit/prompts.ts` constants busts the cache. The first call after an edit will see `cacheCreate > 0`; subsequent calls should report `cacheRead > 0`.
- **AuditLog write race**: `onlyAdmin` writer; the in-process mutex in `log-onchain.ts` serializes all broadcasts. Don't remove it.
- **Source loader fallback**: if no verified source, the pipeline runs in degraded mode (`sourceMissing: true`) — surface this in any UI; never silently downgrade.
- **MCP stdio**: anything written to stdout that isn't MCP framing corrupts the protocol. Always use `process.stderr.write` for diagnostics in the MCP path.

## How to add a new audit signal

1. Add a new module under `agent/audit/` that returns `AuditFinding[]`.
2. Wire it into `pipeline.ts` between the existing risk-scan and dual-LLM steps.
3. Pass its findings to `arbiterMerge(claude, okx, [...scannerFindings, ...newFindings])` (or extend the arbiter to handle a third source).
4. Add tests next to the new file.
