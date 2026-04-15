---
name: audit-oracle-monitor
description: "Watch a smart contract for upgrades. When the EIP1967 implementation slot or bytecode changes, automatically trigger a fresh Audit-Oracle audit and alert. Triggers: 'watch contract for upgrades', 're-audit on impl change', 'alert on bytecode change at 0x...', 'monitor 0x... for proxy upgrades', 'add upgrade watcher', 'audit-oracle monitor'."
license: MIT
metadata:
  author: audit-oracle
  version: "1.0.0"
---

# Audit-Oracle Monitor — Autonomous re-audit on contract upgrade

Most on-chain risk doesn't come from contracts you've already audited — it comes from contracts that **changed after your audit**. This skill watches a target contract's EIP-1967 implementation slot (proxies) and raw bytecode hash (non-proxies). When either changes, it fires a fresh `audit-oracle-action` audit and alerts via SSE / log / optional webhook. Fully autonomous; no human required.

## Architecture

```
User: "Watch contract 0xVault on X Layer for upgrades"
  |
  v
[1] POST {AUDIT_ORACLE_URL}/monitor/watch  → register watcher (id, lastImplHash)
[2] watcher loop polls every POLL_INTERVAL_SEC (default 60s):
       - read EIP-1967 slot (0x360894...4bbc)
       - read getBytecode(addr) hash
       - compare with lastImplHash
[3] On change:
       - emit SSE { type:"monitor", event:"upgrade-detected", ... }
       - call audit-oracle-action (deep depth) for the new implementation
       - persist the new audit's reportId against the watcher
[4] Watcher state survives restart (saved in agent state)
```

## Prerequisites

1. Audit-Oracle service running with `MCP_ENABLED=true` (recommended).
2. Caller TEE wallet has USDC on X Layer (each upgrade triggers a paid audit).
3. Env: `AUDIT_ORACLE_URL`, `MONITOR_POLL_INTERVAL_SEC` (default 60).

## Command Index

| # | Command | Description |
|---|---------|-------------|
| 1 | Register watcher | `POST /monitor/watch` |
| 2 | List watchers | Inspect agent state |
| 3 | Cancel watcher | `DELETE /monitor/watch/:id` |
| 4 | Inspect history | List reports linked to a watcher |

## Main Flow

### Step 1 — Register a watcher

```bash
curl -X POST $AUDIT_ORACLE_URL/monitor/watch \
  -H 'Content-Type: application/json' \
  -d '{"chainId":196,"contractAddress":"0xVault","createdBy":"<your-tag>"}'
```

Response includes `id` (uuid) — keep this for cancellation. The watcher captures the current implementation hash as the baseline.

### Step 2 — Watcher poll cycle (server-side)

The agent polls every `MONITOR_POLL_INTERVAL_SEC`:

```typescript
const slot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"; // EIP-1967 impl slot
const impl = await publicClient.getStorageAt({ address, slot });
const code = await publicClient.getBytecode({ address });
const hash = keccak256(code ?? "0x");
if (impl !== watcher.lastImplementation || hash !== watcher.lastBytecodeHash) {
  // upgrade detected → trigger audit
}
```

### Step 3 — On upgrade: trigger audit

The watcher invokes the audit pipeline directly (server has the TEE wallet). The new audit's `reportId` is appended to the watcher's history, and an SSE event is fired:

```json
{ "type":"monitor", "watcherId":"...", "contractAddress":"0xVault",
  "event":"upgrade-detected → audit complete", "reportId":"...", "verdict":"WARN" }
```

### Step 4 — Inspect a watcher

```bash
curl -s $AUDIT_ORACLE_URL/monitor/watch/<id> | jq .
```

Returns watcher metadata + last 10 reports it produced.

### Step 5 — Cancel

```bash
curl -X DELETE $AUDIT_ORACLE_URL/monitor/watch/<id>
```

## Critical Rules

| Rule | Detail |
|------|--------|
| One paid audit per upgrade | Watchers don't bypass x402 — each fired audit costs 0.5 USDC (deep depth) |
| Backoff on errors | If 3 consecutive polls fail, double the interval (max 1 hour) before alerting |
| Don't re-audit identical impl | Some proxies write the same impl twice; only fire when the hash actually changes |
| Persist across restart | Watcher state lives in `STATE_PATH`; on restart, baseline is recomputed once and history retained |

## Error Reference

| Error | Cause | Fix |
|-------|-------|-----|
| `watcher not found` | id typo or watcher cancelled | List watchers; re-register if needed |
| Watcher fires but audit fails with 402 | Caller TEE wallet ran out of USDC | Run `audit-oracle-fund` to top up |
| EIP-1967 slot returns `0x0…0` | Contract is not a proxy — fall back to bytecode-hash mode automatically | No action needed |
| Repeated `Upgraded` events with same impl | Some proxies emit on every admin call | Filter on `lastImplementation` to suppress noise |
