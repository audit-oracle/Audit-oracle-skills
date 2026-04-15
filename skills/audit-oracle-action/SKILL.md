---
name: audit-oracle-action
description: "Pay-as-you-go AI smart-contract audit via x402 micropayment. Calls the Audit-Oracle service, signs a USDC fee in the TEE wallet, and returns a dual-engine security report. Triggers: 'audit contract 0x...', 'scan smart contract', 'review solidity for vulns', 'security audit on chain X', 'audit oracle this address', 'pay for audit', 'check this contract', '审计这个合约'."
license: MIT
metadata:
  author: audit-oracle
  version: "1.0.0"
---

# Audit-Oracle Action — Agent-to-Agent Audit via x402

Buy an AI security audit for any smart contract, paid with a USDC micropayment over **x402**. No API keys, no signups — your TEE wallet signs the fee, the Audit-Oracle service runs OKX risk-detection + dual-LLM source review, logs the verdict to X Layer, and returns a JSON report (with optional PDF). Powered by **okx-x402-payment**, **okx-agentic-wallet**, **okx-security**, and the Audit-Oracle service running on X Layer.

## Architecture

```
User: "Audit contract 0xabc on X Layer (deep)"
  |
  v
[1] POST {AUDIT_ORACLE_URL}/audit  →  HTTP 402 + base64 challenge
[2] Decode challenge → extract amount/asset/payTo/nonce
[3] onchainos payment x402-pay ...      ← TEE signs EIP-3009
[4] POST again with X-Payment header
[5] Server settles USDC on-chain, runs pipeline
[6] Returns AuditReport JSON (verdict, score, findings, AuditLog tx)
```

## Prerequisites

1. **Login to Agentic Wallet** (one-time):
   ```bash
   onchainos wallet login <email>
   onchainos wallet verify <code>
   ```
2. **Caller wallet must hold USDC on X Layer.** Use `audit-oracle-fund` to top up if needed.
3. **Audit-Oracle service must be reachable.** Default `http://localhost:7878`.
4. Required env: `AUDIT_ORACLE_URL`.

## Command Index

| # | Command | Description |
|---|---------|-------------|
| 1 | Initial POST | Hit `/audit` to receive HTTP 402 challenge |
| 2 | x402-pay | Sign USDC payment via okx-x402-payment in TEE |
| 3 | Retry POST | Re-send with `X-Payment` header |
| 4 | Parse report | Extract verdict, findings, txHash, reportId |

## Main Flow

### Step 1 — Issue audit request, expect HTTP 402

```bash
curl -i -X POST $AUDIT_ORACLE_URL/audit \
  -H 'Content-Type: application/json' \
  -d '{"chainId":196,"contractAddress":"0x...","options":{"depth":"deep"}}'
```

Response status will be `402 Payment Required`. Body is base64-encoded x402 challenge JSON. Decode it:

```bash
echo "<body>" | base64 -d
# {
#   "x402Version": 1,
#   "accepts": [{
#     "scheme": "exact", "network": "xlayer",
#     "amount": "500000",                 # 0.5 USDC for deep, 100000 for quick
#     "asset": "0x74b7f163...d22",        # USDC on X Layer
#     "payTo": "0x...",                   # Audit-Oracle receiver
#     "extra": {"nonce":"...", "depth":"deep"}
#   }]
# }
```

### Step 2 — TEE-sign the x402 payment

```bash
onchainos payment x402-pay \
  --network xlayer \
  --amount 500000 \
  --pay-to <accept.payTo> \
  --asset <accept.asset> \
  --max-timeout-seconds 300
```

Returns `{"signature":"0x...","authorization":{...}}` — TEE-signed EIP-3009 transferWithAuthorization.

### Step 3 — Re-send with X-Payment header

```bash
HEADER=$(jq -nc --arg s "$SIG" --argjson a "$AUTH" '{signature:$s,authorization:$a}' | base64)

curl -X POST $AUDIT_ORACLE_URL/audit \
  -H 'Content-Type: application/json' \
  -H "X-Payment: $HEADER" \
  -d '{"chainId":196,"contractAddress":"0x...","options":{"depth":"deep"}}'
```

### Step 4 — Parse the AuditReport JSON

```json
{
  "ok": true,
  "reportId": "<sha256>",
  "verdict": "PASS|WARN|BLOCK",
  "score": 88,
  "findings": [
    { "id":"merged-swc:SWC-107", "severity":"HIGH", "source":"both",
      "title":"Cross-function reentrancy in withdraw()", "swcId":"SWC-107",
      "location":{"file":"Vault.sol","lines":[124,138]} }
  ],
  "consensus": { "agreement": 0.83, "disagreements": [...] },
  "onchain": { "auditLogTxHash":"0x...", "blockNumber": 12345678,
               "xLayerExplorerUrl":"https://www.oklink.com/xlayer/tx/0x..." },
  "payment": { "txHash":"0x...", "payer":"0x...", "amount":"500000", "asset":"USDC", "depth":"deep" },
  "pdfUrl": "/report/<reportId>/pdf"
}
```

## Critical Rules

| Rule | Detail |
|------|--------|
| Always pass `--force` | x402-pay and any wallet contract-call need `--force` to skip the interactive confirm prompt |
| Match nonce | The server's idempotency key is `authorization.nonce`; do NOT generate a new one on retry |
| Expect 402 first | If the very first POST returns 200, the server is mis-configured (no payment gate) |
| Verify chainId | `accept.extra.chainId` must equal your target audit chain (currently X Layer = 196) |
| Quick vs deep | `depth=quick` (0.1 USDC) → Claude only; `depth=deep` (0.5 USDC) → dual-engine + cross-validation |

## Error Reference

| Error | Cause | Fix |
|-------|-------|-----|
| HTTP 400 `bad X-Payment header` | Header is not valid base64 JSON | Re-encode `{signature, authorization}` with `base64 -w0` |
| HTTP 402 with `wrong recipient` | `payTo` you signed differs from server's `AUDIT_FEE_RECEIVER` | Use the `payTo` value FROM the 402 response, never hardcode |
| HTTP 402 with `insufficient amount` | Signed amount < expected fee | Use the `amount` value from the 402 response |
| HTTP 409 `nonce already used` | You replayed an old payment | Re-issue request to get a fresh challenge nonce |
| HTTP 500 `audit pipeline threw` | Server-side LLM or scan error | Inspect server logs; retry usually succeeds |
| `x402-pay` exit 2 | TEE wallet asked for confirmation | Add `--force` (already in step 2) |
| `wallet contract-call: insufficient balance` | Caller wallet has no USDC on X Layer | Run `audit-oracle-fund` skill |
