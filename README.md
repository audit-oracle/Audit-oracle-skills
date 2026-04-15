# Audit-Oracle

**An autonomous AI smart-contract audit kernel that other AI agents can rent on demand via x402 micropayments.** Built for the OKX Onchain OS Hackathon.

When an external agent finds a contract it doesn't trust, it sends one HTTP request. Audit-Oracle answers with HTTP 402 + an x402 challenge. The caller's TEE wallet auto-signs 0.1 / 0.5 USDC on X Layer, the audit pipeline runs (OKX risk detection + dual-LLM source review with Claude and Onchain OS LLM), and the verdict is written to an on-chain `AuditLog` contract — all without a single API key, password, or human in the loop.

## TL;DR (60-second pitch)

1. **Problem:** AI agents can't audit contracts they encounter on the fly. Today the only options are (a) ignore the risk or (b) wire up an account with a centralized audit API.
2. **OKX hook:** Audit-Oracle is the first **agent-to-agent security marketplace** built natively on OKX Onchain OS — Agentic Wallet TEE for signing, x402 V2 for instant settlement, X Layer for zero-gas attestations, OKX Security Skill for the risk feed.
3. **Live demo:** Run `pnpm demo:audit -- --target 0x… --depth deep` and watch the agent (a) get 402'd, (b) sign 0.5 USDC inside its TEE, (c) post-pay, (d) receive a JSON report with verdict + dual-engine consensus, (e) verify the audit on the X Layer explorer.
4. **Metrics:** every audit produces an on-chain entry — `cast call $AUDIT_LOG_ADDRESS 'count()'` is the live counter judges can refresh.

## Architecture

```
┌──────────────────┐   POST /audit                                ┌──────────────┐
│ Calling Agent    │────────────────────────────────────────────► │ Audit-Oracle │
│  (any AI agent)  │ ◄────────────── HTTP 402 + x402 challenge ── │  HTTP server │
└──────────────────┘                                              │  (Hono :7878)│
   │                                                              └──────┬───────┘
   │ TEE-signs USDC via okx-x402-payment                                 │
   │ POST /audit  +  X-Payment header                                    │
   ▼                                                                     ▼
┌──────────────────────────────────────────────┐         ┌────────────────────────┐
│  x402 settle: USDC.transferWithAuthorization │ ──tx──► │  X Layer (chainId 196) │
└──────────────────┬───────────────────────────┘         └─────────┬──────────────┘
                   ▼                                               │
        ┌──────────────────────┐                                   │
        │ Audit pipeline:      │                                   │
        │  1. load source      │                                   │
        │  2. okx-security     │  ◄─ okx-cli wrapper ──┐           │
        │  3. Claude + OKX LLM │                       │           │
        │  4. arbiter merge    │                       │           │
        │  5. assemble report  │                       │           │
        │  6. log on-chain     │ ──── AuditLog.logAudit() ─────────┘
        └──────────┬───────────┘
                   ▼
            JSON / PDF report + reportId
```

## Tech surface (OKX scoring crosswalk)

| Dimension | What we ship |
|-----------|--------------|
| Technical Implementation | Live HTTP server + MCP server + 4 SKILL.md + AuditLog contract on X Layer mainnet, every audit verifiable on-chain |
| OKX Ecosystem Integration | **okx-agentic-wallet** (TEE signing) + **okx-security** (tx-scan, dapp-scan, sig-scan) + **okx-x402-payment** (USDC EIP-3009) + **okx-dex-swap** (cross-chain top-up) + X Layer contract |
| Innovation | Agent-to-agent x402 marketplace + dual-LLM cross-validation + EIP-7702 batched post-audit ops |
| User Experience | 4 natural-language Skills callable by any AI client; one-shot `pnpm demo:audit` end-to-end demo |

| Special prize | How we hit it |
|---------------|---------------|
| AI Agent | The pipeline runs without human confirmation; TEE signs autonomously |
| X Layer | `AuditLog.sol` deployed + populated with every demo audit; chainId 196 |
| DeFi (cross-chain) | `audit-oracle-fund` swap path moves USDC across chains via OKX DEX |
| Innovation | EIP-7702 demo (`pnpm demo:7702`) bundles approve + downstream call in one tx |

## Quick start

```bash
# 1. Install
pnpm install

# 2. Copy + edit env
cp .env.example .env

# 3. Login the TEE wallet (one-time)
onchainos wallet login your@email.com
onchainos wallet verify <code>

# 4. Deploy AuditLog to X Layer
pnpm deploy:contract        # writes AUDIT_LOG_ADDRESS back into .env

# 5. Boot the agent
pnpm agent                  # HTTP API on :7878
# (optional, in another shell) MCP stdio server:
pnpm agent:mcp

# 6. End-to-end demo
pnpm demo:audit -- --target 0x<verified-contract> --depth deep

# 7. (optional) Marketing site
cd web && pnpm install && pnpm dev        # http://localhost:3000
```

## Project layout

```
audit-oracle/
├── agent/
│   ├── api/server.ts          # Hono HTTP — /audit /report /sse /monitor
│   ├── audit/                  # 6-step pipeline (source → scan → dual-LLM → arbiter → report → log)
│   ├── x402/                   # 402 challenge / nonce store / verify-and-settle / caller helper
│   ├── eip7702/                # batch executor + delegate ABI
│   ├── monitor/watcher.ts      # EIP-1967 + bytecode poll loop, auto re-audit
│   ├── mcp/server.ts           # MCP stdio server (4 tools)
│   ├── lib/                    # okx-cli, viem, logger, pdf, source-fetch
│   ├── config.ts state.ts
│   └── index.ts
├── contracts/
│   ├── src/AuditLog.sol        # On-chain audit ledger
│   └── src/BatchCallDelegate.sol  # EIP-7702 batch executor
├── skills/                      # 4 SKILL.md bundles
│   ├── audit-oracle-action/   #   x402 paid audit (primary)
│   ├── audit-oracle-analyze/  #   read-only finding explainer
│   ├── audit-oracle-fund/     #   cross-chain USDC top-up
│   └── audit-oracle-monitor/  #   re-audit on contract upgrade
├── scripts/
│   ├── deploy-contract.ts
│   ├── demo-audit.ts
│   ├── demo-7702.ts
│   └── seed-fixtures.ts
└── web/                         # Marketing & live demo site (Next.js 15 + Tailwind v4)
    ├── app/                       #   layout.tsx, page.tsx, globals.css
    ├── components/                #   Hero, HowItWorks, Architecture, Skills, TryItLive, LiveCounter, Footer
    ├── lib/chain.ts               #   viem X Layer client + AuditLog ABI
    └── public/                    #   audit-oracle.png / audit-oracle.mp4
```

## Live tx hashes (X Layer mainnet, chainId 196)

`AuditLog` deployed at **`0x68dB44B4fe0c244216DEa17735D93EB59D6E630e`**  ·  admin = TEE Account 3 (`0xb23a…920b`)

| # | What | Tx hash | Explorer |
|---|------|---------|----------|
| 1 | Deployer EOA funding (TEE → ephemeral, 0.015 OKB) | `0xf95153ba…06946` | [oklink](https://www.oklink.com/xlayer/tx/0xf95153bac1b62a1c28f5128b00327811dc49e1ea1173c77333ba103439f06946) |
| 2 | `AuditLog` contract deployment (block 57396323, gasUsed 777 671) | `0x9088f892…2f1e1` | [oklink](https://www.oklink.com/xlayer/tx/0x9088f892449d6be07d27ad05d2079c8afde8bbc4db0c4919c2b96c755292f1e1) |
| 3 | x402 quick-depth settle — 0.1 USDC `transferWithAuthorization` | `0xee533cad…6b764` | [oklink](https://www.oklink.com/xlayer/tx/0xee533cadc2cddd6c1122604f7e4c3469da26d94bfa90e3f1cea1f215a526b764) |
| 4 | `AuditLog.logAudit` PASS / 98 (report `c628dfd1…`, block 57396450) | `0x87046f05…ebe45` | [oklink](https://www.oklink.com/xlayer/tx/0x87046f05fce5ddf89b80dc84400aa4acc4a446edf641d0eaead0aa69a8eebe45) |
| 5 | x402 deep-depth settle — 0.5 USDC `transferWithAuthorization` | `0xd7ce067c…fc119` | [oklink](https://www.oklink.com/xlayer/tx/0xd7ce067cc5766764c8992f4d082ae557b97df25fe9b1ffcc51c8a72c8a4fc119) |
| 6 | `AuditLog.logAudit` PASS / 98 (report `4bf9aaab…`, block 57396473) | `0x5fcda954…d411a` | [oklink](https://www.oklink.com/xlayer/tx/0x5fcda95481c077e9524dc34287479368833797b1a85edf1ecab5717566dd411a) |

After this run: `AuditLog.count() == 2`. Gas spent: ~0.016 OKB (~$1.40). Net USDC spent: 0 (payer == receiver for the demo — the signed EIP-3009 authorizations are real and verifiable on-chain nonetheless).

Live counter:
```bash
cast call $AUDIT_LOG_ADDRESS 'count() (uint256)' --rpc-url https://rpc.xlayer.tech
```

## Key environment variables (see `.env.example` for the full list)

| Var | Purpose |
|-----|---------|
| `XLAYER_RPC_URL` | RPC endpoint (default: rpc.xlayer.tech) |
| `USDC_XLAYER_ADDRESS` | USDC contract on X Layer |
| `AUDIT_LOG_ADDRESS` | Set automatically by `pnpm deploy:contract` |
| `AUDIT_FEE_RECEIVER` | TEE wallet that owns AuditLog (must hold OKB for gas) |
| `AUDIT_FEE_QUICK` / `AUDIT_FEE_DEEP` | x402 fees in USDC minimal units (100 000 / 500 000) |
| `ANTHROPIC_API_KEY` + `CLAUDE_MODEL` | Claude engine |
| `OKX_LLM_ENDPOINT` + `OKX_LLM_API_KEY` + `OKX_LLM_MODEL` | OKX LLM engine (deep depth only) |
| `BATCH_CALL_DELEGATE_ADDRESS` | EIP-7702 demo target |

## Tests

```bash
pnpm test          # vitest suite
pnpm typecheck     # tsc --noEmit
```

## License

MIT.
