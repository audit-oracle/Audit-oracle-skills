---
name: audit-oracle-analyze
description: "Read-only analysis of an existing Audit-Oracle report. Explains findings in plain language, suggests remediation diffs, links SWC entries, compares two reports. No payment, no on-chain writes. Triggers: 'explain finding F-3', 'interpret report 0x...', 'remediation for SWC-107', 'compare audit reports', 'what does this audit mean', 'summarize report 0x...', '解读这份审计报告'."
license: MIT
metadata:
  author: audit-oracle
  version: "1.0.0"
---

# Audit-Oracle Analyze — Plain-language audit explainer

Take any AuditReport produced by `audit-oracle-action` and turn it into something a human (or another agent) can act on: explain each finding, propose a Solidity diff that fixes it, link to the SWC Registry entry, compare two reports for the same contract over time. Read-only — no x402 payment required, no on-chain writes.

## Architecture

```
User: "Explain finding 'merged-swc:SWC-107' in report 0x<reportId>"
  |
  v
[1] GET {AUDIT_ORACLE_URL}/report/<reportId>   ← cached JSON
[2] Locate finding by id; pull severity, location, swcId, description
[3] Look up SWC Registry entry (https://swcregistry.io/docs/SWC-NNN)
[4] Generate plain-language explanation + minimal remediation diff
[5] (optional) Diff against an earlier report for the same contract
```

## Prerequisites

1. Audit-Oracle service reachable at `AUDIT_ORACLE_URL`.
2. A `reportId` (sha256 hex string) — produced by `audit-oracle-action`, also visible in the AuditLog contract via `AuditLog.getByReportId(bytes32)`.

## Command Index

| # | Command | Description |
|---|---------|-------------|
| 1 | Fetch report | `GET /report/:reportId` returns full JSON |
| 2 | Explain finding | Plain-English breakdown + SWC link |
| 3 | Suggest diff | Minimal Solidity patch sketch |
| 4 | Compare reports | Diff two reportIds for the same contract |

## Main Flow

### Step 1 — Fetch the report

```bash
curl -s $AUDIT_ORACLE_URL/report/<reportId> | jq .
```

If the report is not in the in-memory cache, fall back to the on-chain record:

```bash
cast call $AUDIT_LOG_ADDRESS \
  'getByReportId(bytes32)((uint40,bytes32,address,uint8,uint8,address,string))' \
  0x<reportId> --rpc-url $XLAYER_RPC_URL
```

The on-chain record is the canonical source of truth (the off-chain JSON is a richer view of the same audit).

### Step 2 — Explain a specific finding

```bash
jq '.findings[] | select(.id=="merged-swc:SWC-107")' report.json
```

Then build a human-friendly explanation:
- **What:** name the vulnerability class (e.g., "cross-function reentrancy")
- **Where:** file + line range, plus the function name from source
- **Why dangerous:** describe the exploit step-by-step in 2-3 sentences
- **Reference:** link to `https://swcregistry.io/docs/<swcId>` if `swcId` present
- **Source agreement:** if `source: "both"` mention dual-engine consensus; if single-source, note which engine flagged it

### Step 3 — Suggest a remediation diff

For each finding, produce a minimal patch sketch. Examples:
- **SWC-107 (reentrancy):** add `nonReentrant` modifier; move state writes BEFORE external calls (Checks-Effects-Interactions).
- **SWC-104 (unchecked call):** replace bare `.call(...)` with `(bool ok, ) = ...; require(ok, "call failed");`
- **SWC-115 (tx.origin auth):** swap `tx.origin` for `msg.sender`.

### Step 4 — Compare two reports

```bash
diff <(curl -s $AUDIT_ORACLE_URL/report/<oldId> | jq -S .findings) \
     <(curl -s $AUDIT_ORACLE_URL/report/<newId> | jq -S .findings)
```

Report:
- New findings introduced
- Findings resolved
- Score delta (`new.score - old.score`)
- Verdict change (PASS → WARN, etc.)

## Critical Rules

| Rule | Detail |
|------|--------|
| Never invent details | If a finding lacks `location` or `swcId`, do NOT fabricate them — say "no location reported" |
| Trust on-chain over JSON | If the AuditLog record's verdict differs from the cached JSON, the chain wins (JSON cache may be stale) |
| Cite consensus honestly | If `consensus.agreement < 0.5`, surface this — it means the two LLMs disagreed substantially |

## Error Reference

| Error | Cause | Fix |
|-------|-------|-----|
| HTTP 404 from `/report/:id` | Report not in in-memory cache (server restarted) | Use the on-chain `AuditLog.getByReportId` view; only the JSON details are lost, the verdict is on-chain |
| Empty `findings` array | Audit found nothing or source was unverified (`sourceMissing: true`) | Check `sourceMissing` flag — if true, the audit ran in degraded mode |
| Cannot resolve SWC link | Finding's `swcId` not present | The auditor was uncertain; do not invent an SWC ID |
