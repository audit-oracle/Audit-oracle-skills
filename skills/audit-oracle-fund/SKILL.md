---
name: audit-oracle-fund
description: "Top up your TEE wallet with USDC on X Layer so future audits don't 402-fail. Uses OKX DEX Swap Aggregator for cross-chain bridging, reports projected audit count. Triggers: 'top up audit wallet', 'fund audit fees', 'bridge USDC to X Layer for audits', 'how many audits can I afford', 'fund Audit-Oracle', 'add USDC for audits'."
license: MIT
metadata:
  author: audit-oracle
  version: "1.0.0"
---

# Audit-Oracle Fund — Cross-chain USDC top-up for audit fees

Move USDC from any chain (Ethereum, Base, Arbitrum, Solana, …) into your TEE wallet on X Layer so the `audit-oracle-action` skill can settle 0.1 / 0.5 USDC x402 payments without failing. Routes via the **OKX DEX Aggregator** (300+ DEXes, best price). Reports how many quick / deep audits the resulting balance can buy.

## Architecture

```
User: "Bridge 50 USDC from Base to X Layer for audits"
  |
  v
[1] Check current X Layer USDC balance (okx-wallet-portfolio)
[2] Quote cross-chain swap (okx-dex-swap quote)
[3] Execute swap with TEE signing (okx-dex-swap execute --force)
[4] Verify USDC arrived on X Layer
[5] Report new balance + projected audit capacity
```

## Prerequisites

1. **Agentic Wallet logged in:**
   ```bash
   onchainos wallet login <email>
   onchainos wallet verify <code>
   ```
2. Source chain wallet holds USDC (or any token swappable to USDC on X Layer).
3. Env: `USDC_XLAYER_ADDRESS` (default `0x74b7f163…d22`).

## Command Index

| # | Command | Description |
|---|---------|-------------|
| 1 | Check balance | Read current X Layer USDC balance |
| 2 | Quote swap | Get cross-chain quote (price + slippage + fees) |
| 3 | Execute swap | TEE-signed cross-chain bridge + swap |
| 4 | Verify arrival | Poll X Layer USDC balance until increase |
| 5 | Project capacity | `floor(balance / 0.5 USDC)` deep audits + remainder |

## Main Flow

### Step 1 — Check current balance

```bash
onchainos portfolio balance --chain 196 --address $AGENT_ADDRESS --token $USDC_XLAYER_ADDRESS
```

If balance ≥ desired audit count × 0.5 USDC → no top-up needed; report and exit.

### Step 2 — Quote the swap

```bash
onchainos swap quote \
  --from-chain <SRC_CHAIN_ID> \
  --to-chain 196 \
  --from-token <SRC_USDC_ADDR> \
  --to-token   $USDC_XLAYER_ADDRESS \
  --amount     <AMOUNT_IN_MINIMAL_UNITS>
```

Inspect `priceImpact`, `bridgeFee`, `estimatedTime`. If price impact > 1% or bridge fee > 0.5 USDC, surface a warning before executing.

### Step 3 — Execute the swap (TEE signs)

```bash
onchainos swap execute \
  --from-chain <SRC_CHAIN_ID> \
  --to-chain 196 \
  --from-token <SRC_USDC_ADDR> \
  --to-token   $USDC_XLAYER_ADDRESS \
  --amount     <AMOUNT_IN_MINIMAL_UNITS> \
  --slippage   0.5 \
  --force
```

Capture the returned `swapTxHash` (and `bridgeTxHash` for cross-chain routes).

### Step 4 — Verify arrival

Poll X Layer USDC balance every 10 seconds for up to 5 minutes:
```bash
onchainos portfolio balance --chain 196 --address $AGENT_ADDRESS --token $USDC_XLAYER_ADDRESS
```

### Step 5 — Project audit capacity

```
new_balance_usdc = balance_minimal / 1_000_000
quick_audits     = floor(new_balance_usdc / 0.1)
deep_audits      = floor(new_balance_usdc / 0.5)
```

Report: "After top-up: X Layer USDC = $N → up to {quick_audits} quick / {deep_audits} deep audits."

## Critical Rules

| Rule | Detail |
|------|--------|
| Always `--force` | DEX swap signing must skip the interactive confirm |
| USDC has 6 decimals | All amounts in minimal units (1 USDC = `1000000`) — never 1e18 |
| Cross-chain takes time | Bridge confirmations 1-5 minutes; do NOT abort polling early |
| Slippage cap | Default `--slippage 0.5` (0.5%); raise only with explicit user confirmation |

## Error Reference

| Error | Cause | Fix |
|-------|-------|-----|
| `quote: no route` | Source/dest pair not supported by aggregator | Try a different intermediate token (USDT, ETH) or a different source chain |
| `execute: insufficient liquidity` | Trade size too large for the chosen route | Split into smaller trades or accept higher slippage |
| Balance unchanged after 5 minutes | Bridge stuck; tx may still pending | Use `cast tx <bridgeTxHash> --rpc-url $XLAYER_RPC_URL` to check status |
| `swap execute` exit 2 | TEE asked for confirmation | Add `--force` (already in step 3) |
